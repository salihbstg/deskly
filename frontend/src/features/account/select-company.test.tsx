import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { rememberReturnTo } from '@/features/auth/return-to'
import { refreshSession } from '@/features/auth/session-refresh'
import { sessionStore } from '@/features/auth/session-store'
import type { Memberships } from '@/features/auth/types'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import {
  apiError,
  COMPANY_ID,
  makeToken,
  mockMe,
  principals,
  signIn,
} from '@/test/session'
import { detail, mockStaffLists } from '@/test/tickets'

const acme = {
  type: 'staff' as const,
  companyId: COMPANY_ID,
  companyName: 'Acme',
}
const other = {
  type: 'customer' as const,
  companyId: '22222222-2222-4222-8222-222222222222',
  companyName: 'Beta',
}

/** Hesap oturumu ve üyelik uçları; bağlam isteklerini toplar. */
function setup(data: Memberships, context?: () => Response) {
  signIn('account')
  mockMe(() => HttpResponse.json(principals.staff()))
  mockStaffLists()
  const calls: { path: string; body: unknown }[] = []
  const record = async (request: Request) =>
    calls.push({
      path: new URL(request.url).pathname.replace('/api/auth/', ''),
      body: await request.json(),
    })
  server.use(
    http.get('*/api/auth/account/me', () =>
      HttpResponse.json(principals.account()),
    ),
    http.get('*/api/auth/memberships', () => HttpResponse.json(data)),
    http.post('*/api/auth/memberships/*', async ({ request }) => {
      await record(request)
      data.pending = []
      return new HttpResponse(null, { status: 204 })
    }),
    http.post('*/api/auth/context', async ({ request }) => {
      await record(request)
      return (
        context?.() ??
        HttpResponse.json({
          accessToken: makeToken('staff'),
          tokenType: 'Bearer',
        })
      )
    }),
  )
  return calls
}

describe('şirket seçimi', () => {
  it('tek üyelikte doğrudan panele geçer', async () => {
    const calls = setup({ memberships: [acme], pending: [] })
    const router = renderApp('/select')
    await waitFor(() => expect(router.state.location.pathname).toBe('/app'))
    expect(calls).toEqual([
      { path: 'context', body: { type: 'staff', companyId: COMPANY_ID } },
    ])
    expect(sessionStore.contextCompany('staff')).toBe(COMPANY_ID)
  })

  it('birden çok üyelikte seçim ister ve onay bekleyeni bağlamaz', async () => {
    const calls = setup({ memberships: [acme], pending: [other] })
    renderApp('/select')
    expect(
      await screen.findByRole('heading', { name: 'Bu üyelikler sizin mi?' }),
    ).toBeInTheDocument()
    expect(calls).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Benim değil' }))
    await waitFor(() =>
      expect(screen.queryByText('Beta')).not.toBeInTheDocument(),
    )
    expect(calls).toEqual([
      {
        path: 'memberships/declines',
        body: { type: 'customer', companyId: other.companyId },
      },
    ])
  })

  it('personel süresi dolduysa yeniden giriş ister', async () => {
    setup({ memberships: [acme], pending: [] }, () =>
      apiError(403, 'REAUTH_REQUIRED'),
    )
    const router = renderApp('/select')
    expect(
      await screen.findByRole('link', { name: 'Yeniden giriş yap' }),
    ).toHaveAttribute('href', '/login')
    expect(router.state.location.pathname).toBe('/select')
  })

  it('hesaptan açılan oturum hesapla yenilenir; üyelik kalkınca düşer', async () => {
    const calls = setup({ memberships: [acme], pending: [] })
    sessionStore.set('staff', makeToken('staff'), true)

    await refreshSession('staff')
    expect(calls.at(-1)).toMatchObject({ path: 'context' })
    expect(sessionStore.hint('staff')).not.toBeNull()

    server.use(
      http.post('*/api/auth/context', () =>
        apiError(404, 'RESOURCE_NOT_FOUND'),
      ),
    )
    await refreshSession('staff')
    expect(sessionStore.hint('staff')).toBeNull()
    // Hesap oturumu sürer.
    expect(sessionStore.hint('account')).not.toBeNull()
  })

  it('hesaptan çıkınca ondan açılan oturum da düşer', () => {
    signIn('account')
    sessionStore.set('staff', makeToken('staff'), true)
    signIn('customer')
    sessionStore.signOut('account')
    expect(sessionStore.hint('staff')).toBeNull()
    // Bağlantıyla açılmış oturum etkilenmez.
    expect(sessionStore.hint('customer')).not.toBeNull()
  })
})

describe('bildirimden gelen talep', () => {
  const TICKET = '33333333-3333-4333-8333-333333333333'
  const link = `/c/${COMPANY_ID}/staff/tickets/${TICKET}`
  const panel = `/app/tickets/${TICKET}`
  const saved = () => localStorage.getItem('deskly.returnTo.account')
  const remember = (path: string) => rememberReturnTo('account', path)
  const ticket = () =>
    server.use(
      http.get('*/api/tickets/:id', () =>
        HttpResponse.json(detail({ id: TICKET })),
      ),
    )

  it('açık hesap oturumunda tek tıkla talebe gider', async () => {
    const calls = setup({ memberships: [acme, other], pending: [] })
    ticket()
    const router = renderApp(link)
    await waitFor(() => expect(router.state.location.pathname).toBe(panel))
    // StrictMode effect'i iki kez çalıştırır.
    expect(calls[0]).toEqual({
      path: 'context',
      body: { type: 'staff', companyId: COMPANY_ID },
    })
    expect(saved()).toBeNull()
  })

  it('girişten sonra talebin şirketine geçer', async () => {
    const calls = setup({ memberships: [acme, other], pending: [] })
    ticket()
    remember(link)
    const router = renderApp('/select?choose=1')
    await waitFor(() => expect(router.state.location.pathname).toBe(panel))
    expect(calls).toHaveLength(1)
  })

  it('onay bekleyen üyelik onaylanınca talebi açar', async () => {
    const data: Memberships = { memberships: [], pending: [acme] }
    let claimed = false
    setup(data, () =>
      claimed
        ? HttpResponse.json({
            accessToken: makeToken('staff'),
            tokenType: 'Bearer',
          })
        : apiError(404, 'NOT_FOUND'),
    )
    ticket()
    server.use(
      http.post('*/api/auth/memberships/claims', () => {
        claimed = true
        data.pending = []
        data.memberships = [acme]
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const router = renderApp(link)
    expect(
      await screen.findByText('Talebi açmak için aşağıdaki üyeliği onaylayın.'),
    ).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Evet, benim' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(panel))
  })

  it('yanlış hesapta farklı hesapla giriş önerir ve hedefi korur', async () => {
    setup({ memberships: [other], pending: [] }, () =>
      apiError(404, 'NOT_FOUND'),
    )
    server.use(
      http.post(
        '*/api/auth/logout',
        () => new HttpResponse(null, { status: 204 }),
      ),
    )
    const router = renderApp(link)
    await userEvent.click(
      await screen.findByRole('button', { name: 'Farklı hesapla giriş yap' }),
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(saved()).toContain(link)
  })

  it('hesap oturumu yoksa merkezi girişte hedefi saklar', async () => {
    const router = renderApp(link)
    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(saved()).toContain(link)
  })

  it('parola belirleme e-postasındaki hedef başka cihazda da açılır', async () => {
    setup({ memberships: [acme], pending: [] })
    sessionStore.clear('account')
    ticket()
    server.use(
      http.post('*/api/auth/account/setup', () =>
        HttpResponse.json({
          accessToken: makeToken('account'),
          tokenType: 'Bearer',
          target: { type: 'staff', companyId: COMPANY_ID, ticketId: TICKET },
        }),
      ),
    )
    const router = renderApp('/account/setup#token=abc')
    await userEvent.type(
      await screen.findByLabelText('Yeni parola'),
      'cok-guclu-parola',
    )
    await userEvent.type(
      screen.getByLabelText('Parola (tekrar)'),
      'cok-guclu-parola',
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Hesabı oluştur' }),
    )
    await waitFor(() => expect(router.state.location.pathname).toBe(panel))
  })
})
