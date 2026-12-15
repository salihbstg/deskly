import { act, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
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
import { server } from '@/test/server'
import { mockStaffLists } from '@/test/tickets'

import { hintKey, sessionStore } from './session-store'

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
    expect(sessionStore.peek('staff')).toBe(token)
  })

  it('bir türün oturumu başka alanı açmaz', async () => {
    signIn('staff')
    renderApp('/portal/tickets')

    expect(await screen.findByText('Oturum açmanız gerekiyor')).toBeVisible()
    await waitFor(() => expect(savedPath('customer')).toBe('/portal/tickets'))
  })

  it('/me 401 dönerse oturumu siler ve girişe yönlendirir', async () => {
    signIn('staff')
    mockMe(() => apiError(401, 'TOKEN_EXPIRED'))
    const router = renderApp('/app/tickets?page=2')

    expect(await heading('Personel girişi')).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/c/${COMPANY_ID}/staff-login`)
    expect(localStorage.getItem(hintKey('staff'))).toBeNull()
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
      expect(sessionStore.peek('staff')).toBe(token)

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

  it('sayfa yenilenince oturum sessizce geri alınır', async () => {
    localStorage.setItem(hintKey('staff'), 'u1:u1')
    const accessToken = makeToken('staff')
    server.use(
      http.post('*/api/auth/refresh', () =>
        Response.json({ accessToken, tokenType: 'Bearer' }),
      ),
    )
    const authorizations = mockMe(json(principals.staff()))
    renderApp('/app')

    expect(await heading('Genel Bakış')).toBeInTheDocument()
    expect(authorizations).toEqual([`Bearer ${accessToken}`])
  })

  it('sunucuda oturum kalmamışsa istek göndermeden girişe yönlendirir', async () => {
    localStorage.setItem(hintKey('staff'), 'u1:u1')
    localStorage.setItem('deskly.company.staff', COMPANY_ID)
    const authorizations = mockMe(json(principals.staff()))
    renderApp('/app')

    expect(await heading('Personel girişi')).toBeInTheDocument()
    expect(localStorage.getItem(hintKey('staff'))).toBeNull()
    expect(savedPath('staff')).toBe('/app')
    expect(authorizations).toEqual([])
  })

  it('yenileme geçici olarak başarısızsa oturum kalır ve tekrar denenir', async () => {
    localStorage.setItem(hintKey('staff'), 'u1:u1')
    let failing = true
    server.use(
      http.post('*/api/auth/refresh', () =>
        failing
          ? apiError(503, 'SERVICE_UNAVAILABLE')
          : Response.json({
              accessToken: makeToken('staff'),
              tokenType: 'Bearer',
            }),
      ),
    )
    mockMe(json(principals.staff()))
    renderApp('/app')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mesaj SERVICE_UNAVAILABLE',
    )
    expect(localStorage.getItem(hintKey('staff'))).not.toBeNull()

    failing = false
    await userEvent.click(screen.getByRole('button', { name: 'Tekrar dene' }))
    expect(await heading('Genel Bakış')).toBeInTheDocument()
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
    expect(sessionStore.peek('staff')).toBeNull()
    expect(sessionStore.peek('customer')).toBe(customer)
    expect(savedPath('staff')).toBeUndefined()
  })

  it('çıkış sunucuya ulaşamazsa oturum açık kalır ve bildirilir', async () => {
    signIn('staff')
    mockMe(json(principals.staff()))
    server.use(
      http.post('*/api/auth/logout', () =>
        apiError(503, 'SERVICE_UNAVAILABLE'),
      ),
    )
    renderApp('/app/account')
    await heading('Hesabım')

    await userEvent.click(screen.getByRole('button', { name: 'Çıkış yap' }))

    expect(
      await screen.findByText('Çıkış yapılamadı. Tekrar deneyin.'),
    ).toBeVisible()
    expect(sessionStore.peek('staff')).not.toBeNull()
  })

  it('cihaz listesinden başka oturum ve tüm oturumlar kapatılır', async () => {
    signIn('staff')
    mockMe(json(principals.staff()))
    const device = (id: string, userAgent: string, current: boolean) => ({
      id,
      userAgent,
      current,
      createdAt: '2026-12-01T10:00:00.000Z',
      lastUsedAt: '2026-12-10T10:00:00.000Z',
    })
    let devices = [
      device('s1', 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', true),
      device('s2', 'Mozilla/5.0 (iPhone) Version/18 Safari/604', false),
    ]
    const deleted: string[] = []
    server.use(
      http.get('*/api/auth/sessions', () => Response.json(devices)),
      http.delete('*/api/auth/sessions/:id', ({ params }) => {
        deleted.push(String(params.id))
        devices = devices.filter((item) => item.id !== params.id)
        return new Response(null, { status: 204 })
      }),
      http.delete('*/api/auth/sessions', () => {
        deleted.push('all')
        return new Response(null, { status: 204 })
      }),
    )
    renderApp('/app/account')

    expect(await screen.findByText('Chrome · Windows')).toBeVisible()
    expect(screen.getByText('Bu cihaz')).toBeVisible()
    await userEvent.click(screen.getByRole('button', { name: 'Oturumu kapat' }))
    await waitFor(() =>
      expect(screen.queryByText('Safari · iOS')).not.toBeInTheDocument(),
    )

    await userEvent.click(
      screen.getByRole('button', { name: 'Tüm cihazlardan çıkış yap' }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Tümünden çık' }))
    expect(await heading('Personel girişi')).toBeInTheDocument()
    expect(deleted).toEqual(['s2', 'all'])
    expect(sessionStore.hint('staff')).toBeNull()
  })
})
