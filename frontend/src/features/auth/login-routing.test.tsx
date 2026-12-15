import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import {
  COMPANY_ID,
  makeToken,
  mockMe,
  principals,
} from '@/test/session'
import { mockStaffLists } from '@/test/tickets'

const PASSWORD = 'dogru-at-pil-zimba'
const RETURN_KEY = 'deskly.returnTo.account'
const OTHER_ID = '22222222-2222-4222-8222-222222222222'

const acme = { type: 'staff' as const, companyId: COMPANY_ID, companyName: 'Acme' }
const beta = { type: 'customer' as const, companyId: OTHER_ID, companyName: 'Beta' }

/** Giriş uçları ve hesabın üyelik listesi. */
function mockLogin(memberships: unknown[]) {
  server.use(
    http.post('*/api/auth/account/sessions', () =>
      HttpResponse.json(
        { accessToken: makeToken('account'), tokenType: 'Bearer' },
        { status: 201 },
      ),
    ),
    http.get('*/api/auth/account/me', () =>
      HttpResponse.json(principals.account()),
    ),
    http.get('*/api/auth/memberships', () =>
      HttpResponse.json({ memberships, pending: [] }),
    ),
    http.post('*/api/auth/context', () =>
      HttpResponse.json({
        accessToken: makeToken('staff'),
        tokenType: 'Bearer',
      }),
    ),
  )
  mockMe(() => HttpResponse.json(principals.staff()))
  mockStaffLists()
}

/** Eski bir "Şirket oluştur" tıklamasının bıraktığı dönüş adresi. */
const staleRegister = () =>
  localStorage.setItem(
    RETURN_KEY,
    JSON.stringify({ path: '/register', at: Date.now() }),
  )

async function signIn() {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('E-posta'), 'ada@ornek.com')
  await user.type(screen.getByLabelText('Parola'), PASSWORD)
  await user.click(screen.getByRole('button', { name: 'Giriş yap' }))
}

describe('giriş sonrası yönlendirme', () => {
  it('eski /register kaydı olsa da tek üyelikli personel panele gider', async () => {
    staleRegister()
    mockLogin([acme])
    const router = renderApp('/login')

    await signIn()

    await waitFor(() => expect(router.state.location.pathname).toBe('/app'))
    expect(screen.queryByLabelText('Şirket adı')).not.toBeInTheDocument()
    expect(localStorage.getItem(RETURN_KEY)).toBeNull()
  })

  it('birden çok üyelikte şirket seçimi açılır', async () => {
    mockLogin([acme, beta])
    const router = renderApp('/login')

    await signIn()

    expect(
      await screen.findByRole('list', { name: 'Şirketlerim' }),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/select')
    expect(screen.getByRole('button', { name: /Acme/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Beta/ })).toBeInTheDocument()
  })

  it('üyeliği olmayan hesap şirket seçim ekranına gider', async () => {
    staleRegister()
    mockLogin([])
    const router = renderApp('/login')

    await signIn()

    expect(
      await screen.findByText('Hesabınıza bağlı bir şirket yok.'),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/select')
    expect(screen.queryByLabelText('Şirket adı')).not.toBeInTheDocument()
  })

  it('"Hesabım var" bağlantısı dönüş adresi yazmaz', async () => {
    localStorage.removeItem(RETURN_KEY)
    const router = renderApp('/register')
    await userEvent.click(
      await screen.findByRole('link', { name: 'Hesabım var, giriş yap' }),
    )

    await waitFor(() => expect(router.state.location.pathname).toBe('/login'))
    expect(localStorage.getItem(RETURN_KEY)).toBeNull()
  })
})
