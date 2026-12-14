import { http } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { server } from '@/test/server'
import { apiError, makeToken, signIn } from '@/test/session'

import { sessionClients } from './clients'
import { sessionStore } from './session-store'
import { SESSION_TYPES } from './types'

/** Yanıtları test serbest bırakana kadar bekletir. */
function heldEndpoint(status: number, code: string) {
  let release = () => {}
  const gate = new Promise<void>((resolve) => (release = resolve))
  const authorizations: (string | null)[] = []
  server.use(
    http.get('*/api/items', async ({ request }) => {
      authorizations.push(request.headers.get('Authorization'))
      await gate
      return apiError(status, code)
    }),
  )
  return { authorizations, release: () => release() }
}

describe('oturum istemcileri', () => {
  it.each(SESSION_TYPES)('%s kendi token\'ını gönderir', async (type) => {
    const tokens = Object.fromEntries(
      SESSION_TYPES.map((item) => [item, signIn(item)]),
    )
    const { authorizations, release } = heldEndpoint(500, 'X')
    release()

    await expect(sessionClients[type].get('/items')).rejects.toBeDefined()
    expect(authorizations).toEqual([`Bearer ${tokens[type]}`])
  })

  it.each(['UNAUTHORIZED', 'INVALID_TOKEN', 'TOKEN_EXPIRED'])(
    '401 %s yalnızca ilgili oturumu kapatır',
    async (code) => {
      signIn('staff')
      const customer = signIn('customer')
      heldEndpoint(401, code).release()

      await expect(sessionClients.staff.get('/items')).rejects.toMatchObject({
        status: 401,
      })
      expect(sessionStore.getToken('staff')).toBeNull()
      expect(sessionStore.getToken('customer')).toBe(customer)
    },
  )

  it.each([
    [401, 'VERIFICATION_LINK_INVALID'],
    [403, 'FORBIDDEN'],
    [403, 'CUSTOMER_BLOCKED'],
    [500, 'INTERNAL_SERVER_ERROR'],
  ])('%i %s oturumu kapatmaz', async (status, code) => {
    const token = signIn('staff')
    heldEndpoint(status, code).release()

    await expect(sessionClients.staff.get('/items')).rejects.toBeDefined()
    expect(sessionStore.getToken('staff')).toBe(token)
  })

  it('eşzamanlı 401 yanıtları oturumu bir kez kapatır', async () => {
    signIn('staff')
    const listener = vi.fn()
    const unsubscribe = sessionStore.subscribe(listener)
    const { release } = heldEndpoint(401, 'TOKEN_EXPIRED')

    const requests = Promise.allSettled([
      sessionClients.staff.get('/items'),
      sessionClients.staff.get('/items'),
      sessionClients.staff.get('/items'),
    ])
    release()
    await requests

    expect(listener).toHaveBeenCalledExactlyOnceWith('staff')
    unsubscribe()
  })

  it('eski token ile geciken 401 yeni oturumu kapatmaz', async () => {
    const old = signIn('staff', makeToken('staff', { sub: 'eski' }))
    const { authorizations, release } = heldEndpoint(401, 'UNAUTHORIZED')

    const request = sessionClients.staff.get('/items')
    await vi.waitFor(() => expect(authorizations).toHaveLength(1))
    const fresh = signIn('staff', makeToken('staff', { sub: 'yeni' }))
    release()
    await expect(request).rejects.toMatchObject({ status: 401 })

    expect(authorizations).toEqual([`Bearer ${old}`])
    expect(sessionStore.getToken('staff')).toBe(fresh)
  })
})
