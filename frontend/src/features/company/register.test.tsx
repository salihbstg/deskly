import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { sessionStore } from '@/features/auth/session-store'
import { mockCompany } from '@/test/company'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import {
  apiError,
  COMPANY_ID,
  makeToken,
  principals,
  signIn,
  mockMe,
} from '@/test/session'

const created = {
  id: COMPANY_ID,
  name: 'Acme',
  isActive: true,
  customerAccessMode: 'RESTRICTED',
  autoCloseHours: 24,
  createdAt: '2026-12-14T09:00:00.000Z',
  updatedAt: '2026-12-14T09:00:00.000Z',
  founder: { id: 'u1', email: 'ada@ornek.com', fullName: 'Ada Lovelace' },
}

const mockAccountMe = () =>
  server.use(
    http.get('*/api/auth/account/me', () =>
      HttpResponse.json(principals.account()),
    ),
  )

/** Açık hesap oturumu. */
function signInAccount() {
  mockAccountMe()
  return signIn('account')
}

function mockRegister(respond: () => Response) {
  const calls: { body: unknown; authorization: string | null }[] = []
  server.use(
    http.post('*/api/companies', async ({ request }) => {
      calls.push({
        body: await request.json(),
        authorization: request.headers.get('Authorization'),
      })
      return respond()
    }),
  )
  return calls
}

async function fill() {
  await userEvent.type(await screen.findByLabelText('Şirket adı'), ' Acme ')
  await userEvent.type(
    screen.getByLabelText('Kurucu adı soyadı'),
    'Ada Lovelace',
  )
}
const submit = () =>
  userEvent.click(screen.getByRole('button', { name: 'Şirket oluştur' }))

describe('şirket kaydı', () => {
  it('oturumsuz ziyaretçiden önce hesap ister', async () => {
    renderApp('/register')

    expect(
      await screen.findByRole('link', { name: 'Hesap oluştur' }),
    ).toHaveAttribute('href', '/account/register')
    expect(screen.queryByLabelText('Şirket adı')).not.toBeInTheDocument()
  })

  it('hesap girişinden sonra şirket formuna değil şirket seçimine gider', async () => {
    mockAccountMe()
    server.use(
      http.post('*/api/auth/account/sessions', () =>
        HttpResponse.json(
          { accessToken: makeToken('account'), tokenType: 'Bearer' },
          { status: 201 },
        ),
      ),
    )
    const router = renderApp('/register')
    await userEvent.click(
      await screen.findByRole('link', { name: 'Hesabım var, giriş yap' }),
    )
    await userEvent.type(
      await screen.findByLabelText('E-posta'),
      'ada@ornek.com',
    )
    await userEvent.type(screen.getByLabelText('Parola'), 'gizli-parola-1')
    await userEvent.click(screen.getByRole('button', { name: 'Giriş yap' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/select'))
    expect(screen.queryByLabelText('Şirket adı')).not.toBeInTheDocument()
  })

  it('boş formu göndermez', async () => {
    signInAccount()
    const calls = mockRegister(() => HttpResponse.json(created))
    renderApp('/register')
    await screen.findByLabelText('Şirket adı')
    await submit()
    expect(
      await screen.findByText('Şirket adı boş bırakılamaz.'),
    ).toBeInTheDocument()
    expect(calls).toEqual([])
  })

  it('e-postayı göndermeden tek istek atar, panele geçirir', async () => {
    const token = signInAccount()
    mockCompany('RESTRICTED')
    const calls = mockRegister(() =>
      HttpResponse.json(created, { status: 201 }),
    )
    const router = renderApp('/register')
    await fill()
    expect(screen.getByText('ada@ornek.com')).toBeInTheDocument()
    expect(screen.queryByLabelText('E-posta')).not.toBeInTheDocument()
    await userEvent.dblClick(
      screen.getByRole('button', { name: 'Şirket oluştur' }),
    )

    expect(
      await screen.findByRole('heading', { name: 'Şirketiniz oluşturuldu' }),
    ).toBeInTheDocument()
    expect(calls).toEqual([
      {
        body: { name: 'Acme', founder: { fullName: 'Ada Lovelace' } },
        authorization: `Bearer ${token}`,
      },
    ])
    expect(screen.getByLabelText('Şirket portal adresi')).toHaveValue(
      `${window.location.origin}/c/${COMPANY_ID}`,
    )

    const contexts: unknown[] = []
    server.use(
      http.post('*/api/auth/context', async ({ request }) => {
        contexts.push(await request.json())
        return HttpResponse.json({
          accessToken: makeToken('staff'),
          tokenType: 'Bearer',
        })
      }),
    )
    mockMe(() => HttpResponse.json(principals.staff()))
    await userEvent.click(screen.getByRole('button', { name: 'Panele git' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/app'))
    expect(contexts).toEqual([{ type: 'staff', companyId: COMPANY_ID }])
  })

  it('backend alan hatasını ilgili alanda gösterir', async () => {
    signInAccount()
    mockRegister(() =>
      apiError(400, 'VALIDATION_ERROR', {
        details: [{ field: 'founder.fullName', message: 'Geçersiz ad.' }],
      }),
    )
    renderApp('/register')
    await fill()
    await submit()
    expect(await screen.findByText('Geçersiz ad.')).toBeInTheDocument()
    expect(screen.getByLabelText('Kurucu adı soyadı')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
  })

  it('sunucu hatasında tekrar denemeden önce uyarır', async () => {
    signInAccount()
    mockRegister(() => apiError(500, 'INTERNAL_SERVER_ERROR'))
    renderApp('/register')
    await fill()
    await submit()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Şirket oluşturulmuş olabilir.',
    )
  })

  it('oturum sunucuda bittiyse yeniden hesap ister', async () => {
    signInAccount()
    mockRegister(() => apiError(401, 'UNAUTHORIZED'))
    renderApp('/register')
    await fill()
    await submit()

    expect(
      await screen.findByRole('link', { name: 'Hesabım var, giriş yap' }),
    ).toBeInTheDocument()
    expect(sessionStore.hint('account')).toBeNull()
  })
})
