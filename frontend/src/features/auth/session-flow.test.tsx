import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { mockCompany } from '@/test/company'
import { renderApp } from '@/test/render-app'
import {
  apiError,
  COMPANY_ID,
  makeToken,
  mockMe,
  principals,
  signIn,
} from '@/test/session'
import { mockRequester } from '@/test/requester'
import { mockStaffLists } from '@/test/tickets'

import { sessionStore, tokenKey } from './session-store'

const heading = (name: string) => screen.findByRole('heading', { name })
const json = (body: unknown) => () => Response.json(body)
const savedPath = (type: string) =>
  (
    JSON.parse(localStorage.getItem(`deskly.returnTo.${type}`) ?? 'null') as {
      path: string
    } | null
  )?.path

describe('oturum ve guard', () => {
  // Yönlendirilen giriş sayfaları şirket bilgisini okur.
  beforeEach(() => {
    mockCompany()
    mockStaffLists()
    mockRequester()
  })

  it.each([
    ['staff', '/app', 'Genel Bakış', principals.staff()],
    ['customer', '/portal/tickets', 'Taleplerim', principals.customer()],
    ['guest', '/guest/ticket', 'Destek talebiniz', principals.guest()],
  ] as const)(
    '%s oturumu GET /me ile doğrulanır',
    async (type, path, title, me) => {
      const token = signIn(type)
      const authorizations = mockMe(json(me))
      renderApp(path)

      expect(await heading(title)).toBeInTheDocument()
      expect(authorizations).toContain(`Bearer ${token}`)
    },
  )

  it('Founder çalışan ve ayar menülerini görür', async () => {
    signIn('staff')
    mockMe(json(principals.staff('FOUNDER')))
    renderApp('/app/team')

    expect(await heading('Çalışanlar')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Şirket Ayarları' })).toBeInTheDocument()
  })

  it('Employee founder sayfasını göremez ama oturumu kapanmaz', async () => {
    const token = signIn('staff')
    mockMe(json(principals.staff('EMPLOYEE')))
    renderApp('/app/settings')

    expect(await screen.findByText('Bu sayfaya yetkiniz yok')).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Çalışanlar' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Talepler' })).toBeInTheDocument()
    expect(sessionStore.getToken('staff')).toBe(token)
  })

  it('bir türün oturumu başka alanı açmaz', async () => {
    signIn('staff')
    renderApp('/portal/tickets')

    expect(await screen.findByText('Oturum açmanız gerekiyor')).toBeVisible()
    expect(savedPath('customer')).toBe('/portal/tickets')
  })

  it('/me 401 dönerse oturumu siler ve girişe yönlendirir', async () => {
    signIn('staff')
    mockMe(() => apiError(401, 'TOKEN_EXPIRED'))
    const router = renderApp('/app/tickets?page=2')

    expect(await heading('Personel girişi')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/c/${COMPANY_ID}/staff-login`)
    expect(localStorage.getItem(tokenKey('staff'))).toBeNull()
    expect(savedPath('staff')).toBe('/app/tickets?page=2')
  })

  it.each([
    [403, 'FORBIDDEN'],
    [500, 'INTERNAL_SERVER_ERROR'],
  ])(
    '/me %i dönerse token kalır; tekrar denenebilir',
    async (status, code) => {
      const token = signIn('staff')
      let failing = true
      mockMe(() =>
        failing ? apiError(status, code) : Response.json(principals.staff()),
      )
      renderApp('/app')

      expect(await screen.findByRole('alert')).toHaveTextContent(
        `mesaj ${code}`,
      )
      expect(sessionStore.getToken('staff')).toBe(token)

      failing = false
      await userEvent.click(
        screen.getByRole('button', { name: 'Tekrar dene' }),
      )
      expect(await heading('Genel Bakış')).toBeInTheDocument()
    },
  )

  it('/me beklenen türde değilse sayfa açılmaz', async () => {
    signIn('staff')
    mockMe(json(principals.customer()))
    renderApp('/app')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'beklenmeyen bir yanıt',
    )
  })

  it('süresi dolmuş token gönderilmeden silinir', async () => {
    const exp = Math.floor(Date.now() / 1000) - 10
    localStorage.setItem(tokenKey('staff'), makeToken('staff', { exp }))
    const authorizations = mockMe(json(principals.staff()))
    renderApp('/app')

    expect(await screen.findByText('Oturum açmanız gerekiyor')).toBeVisible()
    expect(localStorage.getItem(tokenKey('staff'))).toBeNull()
    expect(authorizations).toEqual([])
  })

  it('sayfa açıkken süresi dolan oturum kapanır', async () => {
    const exp = Math.floor(Date.now() / 1000) + 2
    signIn('staff', makeToken('staff', { exp }))
    mockMe(json(principals.staff()))
    renderApp('/app')
    expect(await heading('Genel Bakış')).toBeInTheDocument()

    expect(
      await screen.findByRole(
        'heading',
        { name: 'Personel girişi' },
        { timeout: 4000 },
      ),
    ).toBeInTheDocument()
  })

  it('başka yerde silinen oturum sayfayı kapatır', async () => {
    signIn('guest')
    mockMe(json(principals.guest()))
    renderApp('/guest/ticket')
    expect(await heading('Destek talebiniz')).toBeInTheDocument()

    act(() => sessionStore.clear('guest'))
    expect(await heading('Erişim bağlantısı')).toBeInTheDocument()
  })

  it('kullanıcı değişince önceki kullanıcının verisi gösterilmez', async () => {
    signIn('staff')
    mockMe(json(principals.staff()))
    renderApp('/app')
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument()

    mockMe(json({ ...principals.staff(), fullName: 'Grace Hopper' }))
    act(() => {
      signIn('staff', makeToken('staff', { sub: 'u2' }))
    })

    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument()
    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument()
  })

  it('çıkış yalnızca ilgili token\'ı siler ve returnTo bırakmaz', async () => {
    signIn('staff')
    const customer = signIn('customer')
    mockMe(json(principals.staff()))
    const router = renderApp('/app/account')
    await heading('Hesabım')

    await userEvent.click(screen.getByRole('button', { name: 'Çıkış yap' }))

    expect(await heading('Personel girişi')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/c/${COMPANY_ID}/staff-login`)
    expect(sessionStore.getToken('staff')).toBeNull()
    expect(sessionStore.getToken('customer')).toBe(customer)
    expect(savedPath('staff')).toBeUndefined()
  })
})
