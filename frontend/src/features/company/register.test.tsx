import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import { mockCompany } from '@/test/company'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { apiError, COMPANY_ID } from '@/test/session'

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

function mockRegister(respond: () => Response) {
  const bodies: unknown[] = []
  server.use(
    http.post('*/api/companies', async ({ request }) => {
      bodies.push(await request.json())
      return respond()
    }),
  )
  return bodies
}

async function fill() {
  await userEvent.type(await screen.findByLabelText('Şirket adı'), ' Acme ')
  await userEvent.type(
    screen.getByLabelText('Kurucu adı soyadı'),
    'Ada Lovelace',
  )
  await userEvent.type(screen.getByLabelText('E-posta'), 'ada@ornek.com')
}
const submit = () =>
  userEvent.click(screen.getByRole('button', { name: 'Şirket oluştur' }))

describe('şirket kaydı', () => {
  it('boş formu göndermez', async () => {
    const bodies = mockRegister(() => HttpResponse.json(created))
    renderApp('/register')
    await screen.findByLabelText('Şirket adı')
    await submit()
    expect(
      await screen.findByText('Şirket adı boş bırakılamaz.'),
    ).toBeInTheDocument()
    expect(bodies).toEqual([])
  })

  it('tek istek gönderir, e-posta gönderildi demez, girişe yönlendirir', async () => {
    mockCompany('RESTRICTED')
    const bodies = mockRegister(() =>
      HttpResponse.json(created, { status: 201 }),
    )
    const router = renderApp('/register')
    await fill()
    await userEvent.dblClick(
      screen.getByRole('button', { name: 'Şirket oluştur' }),
    )

    expect(
      await screen.findByRole('heading', { name: 'Şirketiniz oluşturuldu' }),
    ).toBeInTheDocument()
    expect(bodies).toEqual([
      {
        name: 'Acme',
        founder: { fullName: 'Ada Lovelace', email: 'ada@ornek.com' },
      },
    ])
    expect(screen.queryByText(/gönderildi/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Şirket portal adresi')).toHaveValue(
      `${window.location.origin}/c/${COMPANY_ID}`,
    )

    await userEvent.click(
      screen.getByRole('link', { name: 'Giriş bağlantısı iste' }),
    )
    expect(await screen.findByLabelText('E-posta')).toHaveValue(
      'ada@ornek.com',
    )
    expect(router.state.location.pathname).toBe(`/c/${COMPANY_ID}/staff-login`)
  })

  it('backend alan hatasını ilgili alanda gösterir', async () => {
    mockRegister(() =>
      apiError(400, 'VALIDATION_ERROR', {
        details: [{ field: 'founder.email', message: 'Geçersiz e-posta.' }],
      }),
    )
    renderApp('/register')
    await fill()
    await submit()
    expect(await screen.findByText('Geçersiz e-posta.')).toBeInTheDocument()
    expect(screen.getByLabelText('E-posta')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
  })

  it('sunucu hatasında tekrar denemeden önce uyarır', async () => {
    mockRegister(() => apiError(500, 'INTERNAL_SERVER_ERROR'))
    renderApp('/register')
    await fill()
    await submit()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Şirket oluşturulmuş olabilir.',
    )
  })
})
