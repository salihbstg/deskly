import { http } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { server } from '@/test/server'
import { apiError, makeToken, signIn } from '@/test/session'

import { sessionClients } from './clients'
import { logout, refreshSession } from './session-refresh'
import { hintKey, sessionStore } from './session-store'
import type { SessionType } from './types'

const later = () => Math.floor(Date.now() / 1000) + 900
const soon = () => Math.floor(Date.now() / 1000) + 5

/** POST /auth/refresh isteklerini kaydeder. */
function mockRefresh(respond: () => Response | Promise<Response>) {
  const calls: { body: unknown; csrf: string | null }[] = []
  server.use(
    http.post('*/api/auth/refresh', async ({ request }) => {
      calls.push({
        body: await request.json(),
        csrf: request.headers.get('X-Deskly-CSRF'),
      })
      return respond()
    }),
  )
  return calls
}

const issue = (type: SessionType, sub = 'u1') => {
  const accessToken = makeToken(type, { sub, exp: later() })
  return {
    accessToken,
    respond: () => Response.json({ accessToken, tokenType: 'Bearer' }),
  }
}

/** İlk istek TOKEN_EXPIRED, sonrakiler 200 döner. */
function expiringEndpoint() {
  const authorizations: (string | null)[] = []
  server.use(
    http.get('*/api/items', ({ request }) => {
      authorizations.push(request.headers.get('Authorization'))
      return authorizations.length === 1
        ? apiError(401, 'TOKEN_EXPIRED')
        : Response.json({ ok: true })
    }),
  )
  return authorizations
}

describe('sessiz yenileme', () => {
  it('çerez ve CSRF başlığıyla yeniler; eşzamanlı istekler tek istek paylaşır', async () => {
    localStorage.setItem(hintKey('account'), 'u1:u1')
    const { accessToken, respond } = issue('account')
    const calls = mockRefresh(respond)
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    const results = await Promise.all([
      refreshSession('account'),
      refreshSession('account'),
    ])

    expect(results).toEqual([accessToken, accessToken])
    expect(calls).toEqual([{ body: { type: 'account' }, csrf: '1' }])
    // Ayrı origin'de de çerez gönderilir.
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({ credentials: 'include' })
    expect(sessionStore.peek('account')).toBe(accessToken)
  })

  it('401 TOKEN_EXPIRED: yeniler ve isteği bir kez tekrarlar', async () => {
    const old = signIn('account')
    const { accessToken, respond } = issue('account')
    const calls = mockRefresh(respond)
    const authorizations = expiringEndpoint()

    await expect(sessionClients.account.get('/items')).resolves.toEqual({
      ok: true,
    })
    expect(authorizations).toEqual([`Bearer ${old}`, `Bearer ${accessToken}`])
    expect(calls).toHaveLength(1)
  })

  it('tekrarda yine TOKEN_EXPIRED gelirse döngüye girmez', async () => {
    signIn('account')
    const calls = mockRefresh(issue('account').respond)
    server.use(http.get('*/api/items', () => apiError(401, 'TOKEN_EXPIRED')))

    await expect(sessionClients.account.get('/items')).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
    })
    expect(calls).toHaveLength(1)
    expect(sessionStore.hint('account')).toBeNull()
  })

  it('yenileme başka kullanıcı döndürürse istek tekrarlanmaz', async () => {
    signIn('account')
    mockRefresh(issue('account', 'u2').respond)
    const authorizations = expiringEndpoint()

    await expect(sessionClients.account.get('/items')).rejects.toMatchObject({
      status: 401,
    })
    expect(authorizations).toHaveLength(1)
    expect(sessionStore.subject('account')).toBe('u2')
  })

  it('süresi dolmak üzere olan token istekten önce yenilenir', async () => {
    signIn('account', makeToken('account', { exp: soon() }))
    const { accessToken, respond } = issue('account')
    mockRefresh(respond)
    const authorizations: (string | null)[] = []
    server.use(
      http.get('*/api/items', ({ request }) => {
        authorizations.push(request.headers.get('Authorization'))
        return Response.json({})
      }),
    )

    await sessionClients.account.get('/items')
    expect(authorizations).toEqual([`Bearer ${accessToken}`])
  })

  it.each([
    [429, 'RATE_LIMIT_EXCEEDED'],
    [500, 'INTERNAL_SERVER_ERROR'],
    [403, 'FORBIDDEN'],
  ])('yenileme %i dönerse oturum kapanmaz', async (status, code) => {
    signIn('account')
    mockRefresh(() => apiError(status, code))
    expiringEndpoint()

    await expect(sessionClients.account.get('/items')).rejects.toMatchObject({
      status,
    })
    expect(sessionStore.hint('account')).not.toBeNull()
  })

  it.each([
    ['TICKET_CLOSED', 'closed'],
    ['UNAUTHORIZED', null],
  ])('misafirde yenileme %s: oturum kapanır', async (code, reason) => {
    signIn('guest', makeToken('guest', { sub: 't1' }))
    const calls = mockRefresh(() => apiError(401, code))

    await expect(refreshSession('guest')).resolves.toBeNull()
    expect(calls[0].body).toEqual({ type: 'guest', ticketId: 't1' })
    expect(sessionStore.hint('guest')).toBeNull()
    expect(sessionStore.guestEndReason()).toBe(reason)
  })

  it('başka talep için başarısız yenileme açık misafir oturumunu kapatmaz', async () => {
    const token = signIn('guest', makeToken('guest', { sub: 't1' }))
    mockRefresh(() => apiError(401, 'UNAUTHORIZED'))

    await expect(refreshSession('guest', 't2')).resolves.toBeNull()
    expect(sessionStore.peek('guest')).toBe(token)
  })

  it('beklerken çıkış yapılırsa geciken yanıt oturumu geri açmaz', async () => {
    signIn('account')
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { respond } = issue('account')
    const calls = mockRefresh(async () => {
      await gate
      return respond()
    })

    const request = refreshSession('account')
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    sessionStore.signOut('account')
    release()

    await expect(request).resolves.toBeNull()
    expect(sessionStore.hint('account')).toBeNull()
    expect(sessionStore.peek('account')).toBeNull()
  })

  it('logout sunucuya bildirir; ulaşılamazsa oturum açık kalır', async () => {
    signIn('guest', makeToken('guest', { sub: 't1' }))
    server.use(
      http.post('*/api/auth/logout', () =>
        apiError(503, 'SERVICE_UNAVAILABLE'),
      ),
    )
    await expect(logout('guest')).rejects.toMatchObject({ status: 503 })
    expect(sessionStore.hint('guest')).not.toBeNull()

    let body: unknown
    server.use(
      http.post('*/api/auth/logout', async ({ request }) => {
        body = await request.json()
        return new Response(null, { status: 204 })
      }),
    )
    await logout('guest')
    expect(body).toEqual({ type: 'guest', ticketId: 't1' })
    expect(sessionStore.hint('guest')).toBeNull()
  })
})
