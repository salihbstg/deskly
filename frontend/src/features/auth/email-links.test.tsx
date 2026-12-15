import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { StrictMode } from 'react'
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { describe, expect, it, vi } from 'vitest'

import { AppProviders } from '@/app/providers/app-providers'
import { routes } from '@/app/router/routes'
import { renderApp } from '@/test/render-app'
import { mockRequester } from '@/test/requester'
import { server } from '@/test/server'
import {
  apiError,
  makeToken,
  mockMe,
  principals,
  signIn,
} from '@/test/session'

import { rememberReturnTo } from './return-to'
import { sessionStore } from './session-store'

const LINK_TOKEN = 'tek-kullanimlik-baglanti-token-degeri'

/** POST gövdelerini toplar. */
function mockPost(path: string, respond: () => Response) {
  const bodies: unknown[] = []
  server.use(
    http.post(`*/api${path}`, async ({ request }) => {
      expect(request.headers.has('Authorization')).toBe(false)
      bodies.push(await request.json())
      return respond()
    }),
  )
  return bodies
}

const created = (accessToken: string) => () =>
  HttpResponse.json({ accessToken, tokenType: 'Bearer' }, { status: 201 })

const button = (name: string) => screen.findByRole('button', { name })

describe('e-posta bağlantıları', () => {
  it.each([
    ['staff', '/auth/staff/sessions', 'Genel Bakış'],
    ['customer', '/auth/customer/sessions', 'Merhaba, Ada Lovelace'],
  ] as const)(
    '%s bağlantısı yalnızca düğmeyle ve bir kez tüketilir',
    async (type, endpoint, title) => {
      const jwt = makeToken(type)
      const bodies = mockPost(endpoint, created(jwt))
      mockRequester()
      mockMe(() => Response.json(principals[type]()))
      const router = renderApp(`/auth/verify#type=${type}&token=${LINK_TOKEN}`)

      const confirm = await button('Giriş yap')
      await waitFor(() => expect(router.state.location.hash).toBe(''))
      expect(bodies).toEqual([])

      await userEvent.dblClick(confirm)

      expect(
        await screen.findByRole('heading', { name: title }),
      ).toBeInTheDocument()
      expect(bodies).toEqual([{ token: LINK_TOKEN }])
      expect(sessionStore.peek(type)).toBe(jwt)
    },
  )

  it('misafir bağlantısı guest oturumu açar', async () => {
    const bodies = mockPost(
      '/auth/ticket-access-sessions',
      created(makeToken('guest')),
    )
    mockMe(() => Response.json(principals.guest()))
    renderApp(`/ticket-access#token=${LINK_TOKEN}`)

    await userEvent.click(await button('Talebi aç'))

    expect(
      await screen.findByRole('heading', { name: 'Destek talebiniz' }),
    ).toBeInTheDocument()
    expect(bodies).toEqual([{ token: LINK_TOKEN }])
    expect(sessionStore.peek('staff')).toBeNull()
  })

  describe('talebin misafir oturumu varken erişim bağlantısı', () => {
    const url = `/ticket-access#token=${LINK_TOKEN}&ticket=t1`
    const current = () => signIn('guest', makeToken('guest', { sub: 't1' }))

    it('token tüketilmeden talebi açar', async () => {
      const jwt = current()
      const bodies = mockPost('/auth/ticket-access-sessions', created(jwt))
      mockRequester()
      mockMe(() => Response.json(principals.guest()))
      const router = renderApp(url)

      expect(
        await screen.findByRole('heading', { name: 'Destek talebiniz' }),
      ).toBeInTheDocument()
      expect(router.state.location.pathname).toBe('/guest/ticket')
      expect(router.state.location.hash).toBe('')
      expect(bodies).toEqual([])
    })

    it('sunucu oturumu reddederse bağlantı kullanılabilir', async () => {
      current()
      const fresh = makeToken('guest', { sub: 't1', exp: 4_000_000_000 })
      const bodies = mockPost('/auth/ticket-access-sessions', created(fresh))
      mockRequester()
      let attempts = 0
      mockMe(() =>
        ++attempts === 1
          ? apiError(401, 'UNAUTHORIZED')
          : Response.json(principals.guest()),
      )
      renderApp(url)

      await userEvent.click(await button('Talebi aç'))

      expect(
        await screen.findByRole('heading', { name: 'Destek talebiniz' }),
      ).toBeInTheDocument()
      expect(bodies).toEqual([{ token: LINK_TOKEN }])
      expect(sessionStore.peek('guest')).toBe(fresh)
    })

    it('başka talebin oturumu onay adımını atlatmaz', async () => {
      signIn('guest', makeToken('guest', { sub: 't2' }))
      renderApp(url)

      expect(await button('Talebi aç')).toBeInTheDocument()
    })
  })

  it('giriş sonrası kayıtlı sayfaya döner', async () => {
    rememberReturnTo('staff', '/app/categories')
    mockPost('/auth/staff/sessions', created(makeToken('staff')))
    mockMe(() => Response.json(principals.staff()))
    const router = renderApp(`/auth/verify#type=staff&token=${LINK_TOKEN}`)

    await userEvent.click(await button('Giriş yap'))

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/app/categories'),
    )
  })

  it('geçersiz bağlantı mevcut oturumu kapatmaz', async () => {
    const current = signIn('staff')
    mockPost('/auth/staff/sessions', () =>
      apiError(401, 'VERIFICATION_LINK_INVALID'),
    )
    renderApp(`/auth/verify#type=staff&token=${LINK_TOKEN}`)

    await userEvent.click(await button('Giriş yap'))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Yeni bir bağlantı isteyin.',
    )
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(sessionStore.peek('staff')).toBe(current)
  })

  it('geçici hatada yeniden denenebilir ve token loglanmaz', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
      (method) => vi.spyOn(console, method).mockImplementation(() => {}),
    )
    let attempt = 0
    const bodies = mockPost('/auth/ticket-access-sessions', () =>
      ++attempt === 1
        ? apiError(503, 'SERVICE_UNAVAILABLE')
        : created(makeToken('guest'))(),
    )
    mockMe(() => Response.json(principals.guest()))
    renderApp(`/ticket-access#token=${LINK_TOKEN}`)

    await userEvent.click(await button('Talebi aç'))
    await screen.findByRole('alert')
    expect(bodies).toHaveLength(1)

    await userEvent.click(await button('Talebi aç'))
    await screen.findByRole('heading', { name: 'Destek talebiniz' })
    expect(bodies).toHaveLength(2)
    expect(JSON.stringify(logs.map((spy) => spy.mock.calls))).not.toContain(
      LINK_TOKEN,
    )
    logs.forEach((spy) => spy.mockRestore())
  })

  it('e-posta değişikliğini onaylar', async () => {
    const bodies = mockPost(
      '/auth/email-change-confirmations',
      () => new HttpResponse(null, { status: 204 }),
    )
    renderApp(`/email-change#token=${LINK_TOKEN}`)

    await userEvent.click(await button('Yeni adresi doğrula'))

    expect(await screen.findByRole('status')).toHaveTextContent(
      'E-posta adresiniz değiştirildi',
    )
    expect(bodies).toEqual([{ token: LINK_TOKEN }])
  })

  it.each(['/auth/verify', '/auth/verify#type=admin&token=x', '/email-change'])(
    '%s eksik bağlantıda düğme göstermez',
    async (path) => {
      renderApp(path)
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Bağlantı eksik veya hatalı',
      )
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
    },
  )

  it.each([
    `/auth/verify#type=staff&token=${LINK_TOKEN}`,
    `/tickets/new#companyId=c1&token=${LINK_TOKEN}`,
  ])(
    'tarayıcıda %s parçası history.replaceState ile silinir',
    async (url) => {
      window.history.pushState(null, '', url)
      const length = window.history.length
      const replaceState = vi.spyOn(window.history, 'replaceState')
      const router = createBrowserRouter(routes)

      render(
        <StrictMode>
          <AppProviders>
            <RouterProvider router={router} />
          </AppProviders>
        </StrictMode>,
      )

      await waitFor(() => expect(window.location.hash).toBe(''))
      expect(window.location.href).not.toContain(LINK_TOKEN)
      expect(replaceState).toHaveBeenCalled()
      expect(window.history.length).toBe(length)
      replaceState.mockRestore()
      router.dispose()
    },
  )
})
