import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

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
import { mockStaffLists } from '@/test/tickets'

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
