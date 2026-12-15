import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { hintKey, sessionStore } from '@/features/auth/session-store'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { apiError, makeToken, principals, signIn } from '@/test/session'

const heading = (name: string) =>
  screen.findByRole('heading', { level: 1, name })
const TOKEN = 'a'.repeat(43)
const PASSWORD = 'dogru-at-pil-zimba'

const mockAccountMe = () =>
  server.use(
    http.get('*/api/auth/account/me', () =>
      HttpResponse.json(principals.account()),
    ),
  )

/** POST gövdelerini toplar. */
function mockPost(path: string, respond: () => Response) {
  const bodies: unknown[] = []
  server.use(
    http.post(`*/api${path}`, async ({ request }) => {
      bodies.push(await request.json())
      return respond()
    }),
  )
  return bodies
}

const session = () =>
  HttpResponse.json(
    { accessToken: makeToken('account'), tokenType: 'Bearer' },
    { status: 201 },
  )

const fill = async (fields: Record<string, string>, button: string) => {
  const user = userEvent.setup()
  for (const [label, value] of Object.entries(fields)) {
    await user.type(await screen.findByLabelText(label), value)
  }
  await user.click(screen.getByRole('button', { name: button }))
}

const mockMemberships = () =>
  server.use(
    http.get('*/api/auth/memberships', () =>
      HttpResponse.json({ memberships: [], pending: [] }),
    ),
  )

describe('hesap sayfaları', () => {
  it.each([
    ['/account/register', '/auth/account/setup-requests', 'Bağlantı gönder'],
    [
      '/account/forgot-password',
      '/auth/account/password-reset-requests',
      'Sıfırlama bağlantısı gönder',
    ],
  ])('%s bağlantı ister', async (page, endpoint, button) => {
    const bodies = mockPost(endpoint, () =>
      HttpResponse.json({ message: 'Gönderilecek.' }, { status: 202 }),
    )
    renderApp(page)
    await fill({ 'E-posta': 'ada@ornek.com' }, button)

    expect(await screen.findByText('Gönderilecek.')).toBeInTheDocument()
    expect(bodies).toEqual([{ email: 'ada@ornek.com' }])
  })

  it('kurulum parolayı gönderir, oturum açar ve hesabı gösterir', async () => {
    const bodies = mockPost('/auth/account/setup', session)
    mockAccountMe()
    mockMemberships()
    const fetch = vi.spyOn(globalThis, 'fetch')
    const router = renderApp(`/account/setup#token=${TOKEN}`)

    await fill(
      { 'Yeni parola': PASSWORD, 'Parola (tekrar)': PASSWORD },
      'Hesabı oluştur',
    )

    expect(await heading('Şirket seçin')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/select')
    expect(bodies).toEqual([{ token: TOKEN, password: PASSWORD }])
    // Refresh çerezi yazılabilmesi için CSRF başlığı ve credentials gerekir.
    expect(fetch.mock.calls[0][1]?.credentials).toBe('include')
    // Şirket bilgisi taşımayan oturum şirket kaydı yazmaz.
    expect(localStorage.getItem('deskly.company.account')).toBeNull()
  })

  it('token adres çubuğundan silinir', async () => {
    const router = renderApp(`/account/setup#token=${TOKEN}`)

    expect(await heading('Parola belirleyin')).toBeInTheDocument()
    await waitFor(() => expect(router.state.location.hash).toBe(''))
  })

  it('eşleşmeyen veya kısa parola gönderilmez', async () => {
    const bodies = mockPost('/auth/account/setup', session)
    renderApp(`/account/setup#token=${TOKEN}`)

    await fill(
      { 'Yeni parola': 'kisa', 'Parola (tekrar)': 'baska' },
      'Hesabı oluştur',
    )

    expect(
      await screen.findByText('Parola en az 10 karakter olmalıdır.'),
    ).toBeInTheDocument()
    expect(bodies).toEqual([])
  })

  it('geçersiz bağlantıda yenisini önerir', async () => {
    mockPost('/auth/account/password-resets', () =>
      apiError(401, 'VERIFICATION_LINK_INVALID'),
    )
    renderApp(`/account/reset-password#token=${TOKEN}`)

    await fill(
      { 'Yeni parola': PASSWORD, 'Parola (tekrar)': PASSWORD },
      'Parolayı değiştir',
    )

    expect(
      await screen.findByRole('link', { name: 'Yeni bağlantı isteyin' }),
    ).toHaveAttribute('href', '/account/forgot-password')
  })

  it('sıfırlama oturum açmadan girişe yönlendirir', async () => {
    mockPost(
      '/auth/account/password-resets',
      () => new HttpResponse(null, { status: 204 }),
    )
    renderApp(`/account/reset-password#token=${TOKEN}`)

    await fill(
      { 'Yeni parola': PASSWORD, 'Parola (tekrar)': PASSWORD },
      'Parolayı değiştir',
    )

    expect(
      await screen.findByRole('link', { name: 'Giriş yapın' }),
    ).toHaveAttribute('href', '/login')
    expect(localStorage.getItem(hintKey('account'))).toBeNull()
  })

  it('aynı sekmede açılan yeni bağlantı eski sonucu temizler', async () => {
    mockPost(
      '/auth/account/password-resets',
      () => new HttpResponse(null, { status: 204 }),
    )
    const router = renderApp(`/account/reset-password#token=${TOKEN}`)
    await fill(
      { 'Yeni parola': PASSWORD, 'Parola (tekrar)': PASSWORD },
      'Parolayı değiştir',
    )
    await screen.findByRole('link', { name: 'Giriş yapın' })

    await act(() =>
      router.navigate(`/account/reset-password#token=${'b'.repeat(43)}`),
    )

    expect(await screen.findByLabelText('Yeni parola')).toHaveValue('')
  })

  it('korumalı sayfa hesap girişine yönlendirir', async () => {
    mockPost('/auth/account/sessions', session)
    mockAccountMe()
    const router = renderApp('/account')

    expect(await heading('Giriş yap')).toBeInTheDocument()
    await fill({ 'E-posta': 'ada@ornek.com', Parola: PASSWORD }, 'Giriş yap')

    expect(await heading('Hesabım')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/account')
  })

  it('hatalı parolada sunucu mesajını gösterir', async () => {
    mockPost('/auth/account/sessions', () =>
      apiError(401, 'INVALID_CREDENTIALS'),
    )
    renderApp('/account/login')

    await fill({ 'E-posta': 'ada@ornek.com', Parola: PASSWORD }, 'Giriş yap')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mesaj INVALID_CREDENTIALS',
    )
    expect(sessionStore.hint('account')).toBeNull()
  })

  it('hesap oturumu şirket alanlarına giriş sağlamaz', async () => {
    signIn('account')
    mockAccountMe()
    mockMemberships()
    const router = renderApp('/app')

    expect(await heading('Şirket seçin')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/select')
  })
})
