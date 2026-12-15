import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { mockCompany } from '@/test/company'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { apiError, COMPANY_ID } from '@/test/session'

const PAGES = [
  ['staff-login/link', '/auth/staff/login-requests', 'Giriş bağlantısı gönder'],
  ['login/link', '/auth/customer/login-requests', 'Giriş bağlantısı gönder'],
  ['access', '/auth/ticket-access-requests', 'Erişim bağlantısı gönder'],
  [
    'new-ticket',
    '/auth/ticket-verification-requests',
    'Doğrulama bağlantısı gönder',
  ],
] as const

function mockRequest(path: string, respond: () => Response | Promise<Response>) {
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

const accepted = () =>
  HttpResponse.json({ message: 'Sunucunun mesajı.' }, { status: 202 })

async function submit(page: string, button: string, email: string) {
  renderApp(`/c/${COMPANY_ID}/${page}`)
  const input = await screen.findByLabelText('E-posta')
  if (email) await userEvent.type(input, email)
  const submitButton = screen.getByRole('button', { name: button })
  await userEvent.click(submitButton)
  return submitButton
}

describe.each(PAGES)('/c/:companyId/%s', (page, path, button) => {
  it('companyId ve e-postayı gönderir, backend mesajını gösterir', async () => {
    mockCompany()
    const bodies = mockRequest(path, accepted)

    await submit(page, button, '  ada@ornek.com ')

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Sunucunun mesajı.',
    )
    expect(bodies).toEqual([{ companyId: COMPANY_ID, email: 'ada@ornek.com' }])
  })

  it('429 yanıtını açıklar ve yeniden denemeye izin verir', async () => {
    mockCompany()
    const bodies = mockRequest(path, () =>
      apiError(429, 'RATE_LIMIT_EXCEEDED'),
    )

    const submitButton = await submit(page, button, 'ada@ornek.com')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Bir süre bekleyip tekrar deneyin.',
    )
    expect(bodies).toHaveLength(1)
    expect(submitButton).toBeEnabled()
  })
})

describe('giriş bağlantısı formu', () => {
  const [page, path, button] = PAGES[1]

  it('geçersiz adresi göndermez', async () => {
    mockCompany()
    const bodies = mockRequest(path, accepted)

    await submit(page, button, 'gecersiz')

    expect(
      await screen.findByText('Geçerli bir e-posta adresi giriniz.'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('E-posta')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
    expect(bodies).toEqual([])
  })

  it('beklerken ikinci kez gönderilmez', async () => {
    mockCompany()
    const bodies = mockRequest(path, async () => {
      await delay(100)
      return accepted()
    })
    renderApp(`/c/${COMPANY_ID}/${page}`)
    await userEvent.type(
      await screen.findByLabelText('E-posta'),
      'ada@ornek.com{Enter}{Enter}',
    )

    expect(screen.getByRole('button', { name: button })).toBeDisabled()
    await screen.findByRole('status')
    expect(bodies).toHaveLength(1)
  })

  it('backend alan hatasını ilgili alanda gösterir', async () => {
    mockCompany()
    mockRequest(path, () =>
      apiError(400, 'VALIDATION_ERROR', {
        details: [{ field: 'email', message: 'Sunucu: geçersiz adres.' }],
      }),
    )

    await submit(page, button, 'ada@ornek.com')

    expect(
      await screen.findByText('Sunucu: geçersiz adres.'),
    ).toBeInTheDocument()
  })

  it('ağ hatasını gösterir', async () => {
    mockCompany()
    mockRequest(path, () => HttpResponse.error())

    await submit(page, button, 'ada@ornek.com')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sunucuya ulaşılamıyor',
    )
  })

  it('şirket yoksa form göstermez', async () => {
    server.use(
      http.get('*/api/public/companies/:companyId', () =>
        apiError(404, 'RESOURCE_NOT_FOUND'),
      ),
    )
    renderApp('/c/yok/login/link')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Şirket bulunamadı',
    )
    expect(screen.queryByLabelText('E-posta')).not.toBeInTheDocument()
  })

  it('RESTRICTED şirkette misafir doğrulaması istenmez', async () => {
    mockCompany('RESTRICTED')
    renderApp(`/c/${COMPANY_ID}/new-ticket`)

    expect(
      await screen.findByText(/müşteri girişi gerekir/),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('E-posta')).not.toBeInTheDocument()
  })
})
