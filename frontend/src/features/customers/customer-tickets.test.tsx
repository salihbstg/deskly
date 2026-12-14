import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'

import type { StaffRole } from '@/features/auth/types'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { apiError, mockMe, principals, signIn } from '@/test/session'
import { detail, paginated, summary, TICKET_ID } from '@/test/tickets'

const customer = {
  id: 'm1',
  email: 'grace@ornek.com',
  pendingEmail: null,
  fullName: 'Grace Hopper',
  isActive: true,
  emailVerifiedAt: null,
  approvedAt: '2026-12-10T09:00:00.000Z',
  approvedById: 'u1',
  isBlocked: false,
  createdAt: '2026-12-10T09:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
}

const statuses = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] as const
const four = statuses.map((status, index) =>
  summary({
    id: index ? `t${index}` : TICKET_ID,
    subject: `Konu ${status}`,
    status,
  }),
)

function open(
  respond: (query: URLSearchParams) => Response | Promise<Response>,
  role: StaffRole = 'FOUNDER',
  path = '/app/customers/m1',
) {
  const queries: URLSearchParams[] = []
  server.use(
    http.get('*/api/customers/:id', ({ params }) =>
      params.id === customer.id
        ? HttpResponse.json(customer)
        : apiError(404, 'RESOURCE_NOT_FOUND'),
    ),
    http.get('*/api/tickets', ({ request }) => {
      const query = new URL(request.url).searchParams
      queries.push(query)
      return respond(query)
    }),
    http.get('*/api/tickets/:id', () => HttpResponse.json(detail())),
    http.get('*/api/categories', () => paginated([])),
    http.get('*/api/users', () => paginated([])),
  )
  signIn('staff')
  mockMe(() => Response.json(principals.staff(role)))
  return { queries, router: renderApp(path) }
}

const list = () =>
  screen.findByRole('list', { name: 'Müşterinin talepleri' })

describe('müşteri talep geçmişi', () => {
  it('yalnızca bu müşteriyi ister; durum, kategori ve tarihleri gösterir', async () => {
    const { queries } = open(() => paginated(four))
    const items = within(await list()).getAllByRole('listitem')

    expect(items).toHaveLength(4)
    ;['Açık', 'İşlemde', 'Çözüldü', 'Kapalı'].forEach((label, index) =>
      expect(items[index]).toHaveTextContent(label),
    )
    expect(items[0]).toHaveTextContent('Konu OPEN')
    expect(items[0]).toHaveTextContent(four[0].category.name)
    expect(items[0]).toHaveTextContent('Güncelleme:')
    expect(items[0]).toHaveTextContent(TICKET_ID)
    expect(queries[0].get('customerId')).toBe('m1')
    expect(queries[0].get('limit')).toBe('10')
    expect(queries[0].has('email')).toBe(false)
  })

  it('durum, konu ve sayfa sunucuya gönderilir', async () => {
    const { queries, router } = open(() =>
      paginated(four, { total: 11, totalPages: 2 }),
    )
    await userEvent.click(
      await screen.findByRole('button', { name: 'Sonraki' }),
    )
    await screen.findByText('Sayfa 2 / 2')
    expect(queries.at(-1)!.get('page')).toBe('2')

    await userEvent.click(screen.getByRole('combobox', { name: 'Durum' }))
    await userEvent.click(screen.getByRole('option', { name: 'Kapalı' }))
    await userEvent.type(screen.getByLabelText('Konu'), 'fatura')
    await userEvent.click(screen.getByRole('button', { name: 'Ara' }))

    await screen.findByText('Sayfa 1 / 2')
    expect(router.state.location.search).toBe('?status=CLOSED&subject=fatura')
    const last = queries.at(-1)!
    expect([last.get('status'), last.get('subject'), last.get('page')]).toEqual([
      'CLOSED',
      'fatura',
      '1',
    ])
    expect(last.get('customerId')).toBe('m1')
  })

  it('yükleniyor, sonra talep yok durumunu gösterir', async () => {
    open(async () => {
      await delay(100)
      return paginated([])
    })
    expect(
      await screen.findByText('Talepler yükleniyor…'),
    ).toBeInTheDocument()
    expect(
      await screen.findByText('Bu müşterinin destek talebi yok'),
    ).toBeInTheDocument()
  })

  it('filtre sonucu boşsa temizlenebilir', async () => {
    const { router } = open(
      () => paginated([]),
      'FOUNDER',
      '/app/customers/m1?status=CLOSED',
    )
    expect(await screen.findByText('Eşleşen talep yok')).toBeInTheDocument()
    await userEvent.click(
      screen.getByRole('button', { name: 'Filtreleri temizle' }),
    )
    expect(
      await screen.findByText('Bu müşterinin destek talebi yok'),
    ).toBeInTheDocument()
    expect(router.state.location.search).toBe('')
  })

  it('hata hesap bilgilerini kaldırmaz ve tekrar denenebilir', async () => {
    let failed = false
    open(() => {
      if (failed) return paginated(four)
      failed = true
      return apiError(500, 'INTERNAL_SERVER_ERROR')
    })
    const retry = await screen.findByRole('button', { name: 'Tekrar dene' })
    expect(
      screen.getByRole('heading', { level: 1, name: 'Grace Hopper' }),
    ).toBeInTheDocument()
    await userEvent.click(retry)
    expect(await list()).toHaveTextContent('Konu OPEN')
  })

  it('kurucu ayrıntıya gider ve orada da salt okunur kalır', async () => {
    const { router } = open(() => paginated(four))
    await userEvent.click(
      within(await list()).getByRole('link', { name: /Konu OPEN/ }),
    )
    expect(
      await screen.findByRole('heading', { level: 1, name: detail().subject }),
    ).toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/app/tickets/${TICKET_ID}`)
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('çalışan geçmişi görür; listede işlem düğmesi yoktur', async () => {
    open(() => paginated(four), 'EMPLOYEE')
    const history = await list()
    expect(within(history).getAllByRole('link')).toHaveLength(4)
    expect(within(history).queryByRole('button')).not.toBeInTheDocument()
  })

  it('başka şirketin müşterisi için talep istenmez', async () => {
    const { queries } = open(
      () => paginated(four),
      'FOUNDER',
      '/app/customers/baska',
    )
    expect(await screen.findByText('Müşteri bulunamadı')).toBeInTheDocument()
    expect(queries).toEqual([])
  })

  it('müşteri ve misafir oturumu bu ekranı açamaz', async () => {
    signIn('customer')
    signIn('guest')
    renderApp('/app/customers/m1')
    expect(
      await screen.findByRole('heading', { name: 'Oturum açmanız gerekiyor' }),
    ).toBeInTheDocument()
  })
})
