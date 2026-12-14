import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { delay, http, HttpResponse, type HttpHandler } from 'msw'
import { describe, expect, it } from 'vitest'

import type { StaffRole } from '@/features/auth/types'
import { mockCompany } from '@/test/company'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import {
  apiError,
  makeToken,
  mockMe,
  principals,
  signIn,
} from '@/test/session'
import { paginated } from '@/test/tickets'

const customer = (overrides: Record<string, unknown> = {}) => ({
  id: 'm1',
  email: 'grace@ornek.com',
  pendingEmail: null as string | null,
  fullName: 'Grace Hopper',
  isActive: true,
  emailVerifiedAt: null,
  approvedAt: '2026-12-10T09:00:00.000Z' as string | null,
  approvedById: 'u1',
  isBlocked: false,
  createdAt: '2026-12-10T09:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
  ...overrides,
})

function open(
  path: string,
  handlers: HttpHandler[],
  role: StaffRole = 'FOUNDER',
) {
  mockCompany('RESTRICTED')
  server.use(...handlers)
  const token = signIn('staff')
  mockMe(() => Response.json(principals.staff(role)))
  return { token, router: renderApp(path) }
}

/** Müşteri kayıtlarını bellekte tutan sahte backend; istekleri toplar. */
function backend(initial = [customer()]) {
  const state = { customers: initial, calls: [] as [string, unknown][] }
  const change = (id: string, patch: Record<string, unknown>) => {
    state.customers = state.customers.map((c) =>
      c.id === id ? { ...c, ...patch } : c,
    )
  }
  const act = (
    method: 'post' | 'delete',
    suffix: 'approval' | 'block',
    patch: Record<string, unknown>,
  ) =>
    http[method](`*/api/customers/:id/${suffix}`, ({ params }) => {
      state.calls.push([`${method} ${suffix}`, params.id])
      change(params.id as string, patch)
      return new HttpResponse(null, { status: 204 })
    })
  const handlers: HttpHandler[] = [
    http.get('*/api/tickets', () => paginated([])),
    http.get('*/api/customers', () => paginated(state.customers)),
    http.get('*/api/customers/:id', ({ params }) => {
      const found = state.customers.find((c) => c.id === params.id)
      return found
        ? HttpResponse.json(found)
        : apiError(404, 'RESOURCE_NOT_FOUND')
    }),
    http.post('*/api/customers', async ({ request }) => {
      const body = (await request.json()) as Record<string, string>
      state.calls.push(['create', body])
      const created = customer({ id: 'm2', ...body })
      state.customers = [created, ...state.customers]
      return HttpResponse.json(created, { status: 201 })
    }),
    http.patch('*/api/customers/:id', async ({ request, params }) => {
      const body = (await request.json()) as Record<string, string>
      state.calls.push(['update', body])
      return HttpResponse.json(customer({ id: params.id }))
    }),
    act('post', 'approval', { approvedAt: '2026-12-14T09:00:00.000Z' }),
    act('delete', 'approval', { approvedAt: null }),
    act('post', 'block', { isBlocked: true }),
    act('delete', 'block', { isBlocked: false }),
  ]
  return { state, handlers }
}

const click = async (name: string) =>
  userEvent.click(await screen.findByRole('button', { name }))
const confirm = async (name: string) =>
  userEvent.click(
    within(await screen.findByRole('alertdialog')).getByRole('button', {
      name,
    }),
  )
const list = () => screen.findByRole('list', { name: 'Müşteri listesi' })
const rows = async () => within(await list()).getAllByRole('link')

describe('müşteri listesi', () => {
  const many = [
    customer(),
    customer({
      id: 'm3',
      fullName: 'Işıl Kaya',
      email: 'isil@ornek.com',
      approvedAt: null,
    }),
    customer({
      id: 'm4',
      fullName: 'Alan T',
      email: 'alan@ornek.com',
      isBlocked: true,
    }),
  ]

  it('ad ve e-posta ile arar', async () => {
    open('/app/customers', backend(many).handlers)
    expect(await rows()).toHaveLength(3)
    const search = screen.getByLabelText('Ara')

    await userEvent.type(search, 'IŞIL')
    expect(await rows()).toHaveLength(1)
    await userEvent.clear(search)
    await userEvent.type(search, 'ALAN@ornek')
    expect((await rows())[0]).toHaveTextContent('Alan T')
    await userEvent.type(search, 'x')
    expect(await screen.findByText('Eşleşen müşteri yok')).toBeInTheDocument()
  })

  it.each([
    ['Onay bekleyen', 'pending', 'Işıl Kaya'],
    ['Engelli', 'blocked', 'Alan T'],
  ])('%s filtresi', async (label, value, name) => {
    const { router } = open('/app/customers', backend(many).handlers)
    await userEvent.click(
      await screen.findByRole('combobox', { name: 'Durum' }),
    )
    await userEvent.click(screen.getByRole('option', { name: label }))

    expect((await rows()).map((row) => row.textContent)).toEqual([name])
    expect(router.state.location.search).toBe(`?status=${value}`)
  })

  it('yirmiden fazla kaydı sayfalar', async () => {
    const all = Array.from({ length: 21 }, (_, index) =>
      customer({ id: `p${index}`, fullName: `Kişi ${index}` }),
    )
    open('/app/customers', backend(all).handlers)
    expect(await rows()).toHaveLength(20)
    await click('Sonraki')
    expect(await rows()).toHaveLength(1)
  })

  it('yükleniyor ve boş durum; kısıtlı mod açıklaması', async () => {
    open('/app/customers', [
      http.get('*/api/customers', async () => {
        await delay(100)
        return paginated([])
      }),
    ])
    expect(await screen.findByRole('status')).toHaveTextContent('Yükleniyor')
    expect(await screen.findByText('Henüz müşteri yok')).toBeInTheDocument()
    expect(
      await screen.findByText(/yalnızca onaylı müşteriler/),
    ).toBeInTheDocument()
  })

  it('hata durumunda tekrar denenebilir', async () => {
    let failed = false
    open('/app/customers', [
      http.get('*/api/customers', () => {
        if (failed) return paginated([customer()])
        failed = true
        return apiError(500, 'INTERNAL_SERVER_ERROR')
      }),
    ])
    await click('Tekrar dene')
    expect(await list()).toHaveTextContent('Grace Hopper')
  })
})

describe('müşteri işlemleri', () => {
  it('ekler, listeyi yeniler, e-posta gönderildi demez', async () => {
    const { state, handlers } = backend()
    open('/app/customers', handlers, 'EMPLOYEE')

    await click('Yeni müşteri')
    await click('Ekle')
    expect(
      await screen.findByText('Ad soyad boş bırakılamaz.'),
    ).toBeInTheDocument()
    expect(state.calls).toEqual([])

    await userEvent.type(screen.getByLabelText('Ad soyad'), 'Ada B')
    await userEvent.type(screen.getByLabelText('E-posta'), 'adab@ornek.com')
    await click('Ekle')

    expect(await screen.findByRole('status')).toHaveTextContent(
      'E-posta gönderilmez',
    )
    await waitFor(async () => expect(await list()).toHaveTextContent('Ada B'))
    expect(state.calls).toEqual([
      ['create', { fullName: 'Ada B', email: 'adab@ornek.com' }],
    ])
  })

  it('yinelenen adres hatasını formda gösterir', async () => {
    open('/app/customers', [
      http.post('*/api/customers', () => apiError(409, 'RESOURCE_CONFLICT')),
      ...backend().handlers,
    ])
    await click('Yeni müşteri')
    await userEvent.type(screen.getByLabelText('Ad soyad'), 'G')
    await userEvent.type(screen.getByLabelText('E-posta'), 'grace@ornek.com')
    await click('Ekle')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mesaj RESOURCE_CONFLICT',
    )
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('onay bekleyeni onay penceresiyle onaylar ve liste güncellenir', async () => {
    const { state, handlers } = backend([customer({ approvedAt: null })])
    open('/app/customers', handlers)

    await click('Onayla: Grace Hopper')
    expect(state.calls).toEqual([])
    await confirm('Onayla')

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Müşteri onaylandı.',
    )
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Onayla: Grace Hopper' }),
      ).not.toBeInTheDocument(),
    )
    expect(state.calls).toEqual([['post approval', 'm1']])
  })

  it('ayrıntıda onayı kaldırır, engeller ve engeli kaldırır', async () => {
    const { state, handlers } = backend()
    open('/app/customers/m1', handlers)

    await click('Onayı kaldır: Grace Hopper')
    await confirm('Onayı kaldır')
    expect(
      await screen.findByRole('button', { name: 'Onayla: Grace Hopper' }),
    ).toBeInTheDocument()

    await click('Engelle: Grace Hopper')
    await confirm('Engelle')
    await click('Engeli kaldır: Grace Hopper')
    await confirm('Engeli kaldır')
    expect(
      await screen.findByRole('button', { name: 'Engelle: Grace Hopper' }),
    ).toBeInTheDocument()

    expect(state.calls.map(([name]) => name)).toEqual([
      'delete approval',
      'post block',
      'delete block',
    ])
  })

  it('başarısız işlemi bildirir', async () => {
    open('/app/customers/m1', [
      http.post('*/api/customers/:id/block', () =>
        apiError(409, 'COMPANY_INACTIVE'),
      ),
      ...backend().handlers,
    ])
    await click('Engelle: Grace Hopper')
    await confirm('Engelle')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mesaj COMPANY_INACTIVE',
    )
  })

  it('yalnız ad değişince e-posta göndermez', async () => {
    const { state, handlers } = backend()
    open('/app/customers/m1', handlers)

    await click('Düzenle')
    await userEvent.type(screen.getByLabelText('Ad soyad'), ' H.')
    await click('Kaydet')

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Müşteri güncellendi.',
    )
    expect(state.calls).toEqual([['update', { fullName: 'Grace Hopper H.' }]])
  })

  it('bekleyen adres değişikliğini gösterir ve iptal eder', async () => {
    const { state, handlers } = backend([
      customer({ pendingEmail: 'yeni@ornek.com' }),
    ])
    open('/app/customers/m1', handlers)

    expect(await screen.findByText('yeni@ornek.com')).toBeInTheDocument()
    await click('E-posta değişikliğini iptal et: Grace Hopper')
    await confirm('E-posta değişikliğini iptal et')

    await waitFor(() =>
      expect(state.calls).toEqual([['update', { email: 'grace@ornek.com' }]]),
    )
  })
})

describe('engellenen adresler', () => {
  function blocked() {
    const state = {
      entries: [] as { id: string; email: string }[],
      calls: [] as unknown[],
    }
    const handlers = [
      http.get('*/api/blocked-emails', () =>
        paginated(
          state.entries.map((entry) => ({
            ...entry,
            createdAt: '2026-12-10T09:00:00.000Z',
          })),
        ),
      ),
      http.post('*/api/blocked-emails', async ({ request }) => {
        const { email } = (await request.json()) as { email: string }
        state.calls.push(email)
        state.entries = [{ id: 'b1', email }]
        return HttpResponse.json(state.entries[0], { status: 201 })
      }),
      http.delete('*/api/blocked-emails/:id', ({ params }) => {
        state.calls.push(params.id)
        state.entries = []
        return new HttpResponse(null, { status: 204 })
      }),
    ]
    return { state, handlers }
  }

  it('adres engeller ve engeli kaldırır', async () => {
    const { state, handlers } = blocked()
    open('/app/blocked-emails', handlers, 'EMPLOYEE')
    expect(
      await screen.findByText('Engellenen adres yok'),
    ).toBeInTheDocument()

    await userEvent.type(
      screen.getByLabelText('Engellenecek e-posta'),
      'spam@ornek.com',
    )
    await click('Engelle')
    await screen.findByRole('alertdialog')
    expect(state.calls).toEqual([])
    await confirm('Adresi engelle')
    expect(
      await screen.findByRole('list', { name: 'Engel listesi' }),
    ).toHaveTextContent('spam@ornek.com')
    expect(screen.getByLabelText('Engellenecek e-posta')).toHaveValue('')

    await click('Engeli kaldır: spam@ornek.com')
    await confirm('Engeli kaldır')
    expect(
      await screen.findByText('Engellenen adres yok'),
    ).toBeInTheDocument()
    expect(state.calls).toEqual(['spam@ornek.com', 'b1'])
  })

  it('geçersiz adresi göndermez', async () => {
    const { state, handlers } = blocked()
    open('/app/blocked-emails', handlers)
    await userEvent.type(
      await screen.findByLabelText('Engellenecek e-posta'),
      'yanlis',
    )
    await click('Engelle')
    expect(
      await screen.findByText('Geçerli bir e-posta adresi giriniz.'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(state.calls).toEqual([])
  })

  it('liste hatasını gösterir', async () => {
    open('/app/blocked-emails', [
      http.get('*/api/blocked-emails', () =>
        apiError(500, 'INTERNAL_SERVER_ERROR'),
      ),
    ])
    expect(
      await screen.findByRole('button', { name: 'Tekrar dene' }),
    ).toBeInTheDocument()
  })
})

describe('erişim ve şirket ayrımı', () => {
  it.each(['/app/customers', '/app/blocked-emails'])(
    'müşteri ve misafir oturumu %s sayfasını açamaz',
    async (path) => {
      signIn('customer')
      signIn('guest')
      renderApp(path)
      expect(
        await screen.findByRole('heading', {
          name: 'Oturum açmanız gerekiyor',
        }),
      ).toBeInTheDocument()
    },
  )

  it('başka şirketin kaydı bulunamadı olarak gösterilir', async () => {
    open('/app/customers/baska', backend().handlers)
    expect(await screen.findByText('Müşteri bulunamadı')).toBeInTheDocument()
  })

  it('şirket yalnızca token ile belirlenir; oturum değişince eski liste gösterilmez', async () => {
    const seen: [string | null, string][] = []
    let data = [customer()]
    const { token } = open('/app/customers', [
      http.get('*/api/customers', ({ request }) => {
        seen.push([
          request.headers.get('Authorization'),
          new URL(request.url).search,
        ])
        return paginated(data)
      }),
    ])
    expect(await list()).toHaveTextContent('Grace Hopper')
    expect(seen[0]).toEqual([`Bearer ${token}`, '?page=1&limit=100'])

    data = [customer({ id: 'z1', fullName: 'Diğer Şirket Müşterisi' })]
    const next = signIn('staff', makeToken('staff', { sub: 'u9' }))
    await waitFor(async () =>
      expect(await list()).toHaveTextContent('Diğer Şirket Müşterisi'),
    )
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument()
    expect(seen.at(-1)![0]).toBe(`Bearer ${next}`)
  })
})
