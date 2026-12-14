import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse, type HttpHandler } from 'msw'
import { describe, expect, it } from 'vitest'

import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import {
  apiError,
  COMPANY_ID,
  mockMe,
  principals,
  signIn,
} from '@/test/session'
import { mockStaffLists, paginated } from '@/test/tickets'

const user = {
  id: 'u2',
  email: 'grace@ornek.com',
  fullName: 'Grace Hopper',
  role: 'EMPLOYEE',
  isActive: true,
  createdAt: '2026-12-10T09:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
}
const category = { id: 'k1', name: 'Fatura', isActive: true }

function open(path: string, ...handlers: HttpHandler[]) {
  mockStaffLists()
  server.use(...handlers)
  signIn('staff')
  mockMe(() => Response.json(principals.staff('FOUNDER')))
  renderApp(path)
}

/** Gövdeyi toplar ve verilen yanıtı döner. */
function capture(
  method: 'post' | 'patch' | 'delete',
  path: string,
  respond: () => Response = () => new HttpResponse(null, { status: 204 }),
) {
  const bodies: unknown[] = []
  const handler = http[method](`*/api${path}`, async ({ request }) => {
    bodies.push(method === 'delete' ? null : await request.json())
    return respond()
  })
  return { bodies, handler }
}

const click = async (name: string) =>
  userEvent.click(await screen.findByRole('button', { name }))

describe('çalışanlar', () => {
  const users = http.get('*/api/users', () => paginated([user]))

  it('listeler ve yeni çalışan ekler', async () => {
    const create = capture('post', '/users')
    open('/app/team', users, create.handler)

    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument()
    await click('Yeni çalışan')
    const dialog = screen.getByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Ad soyad'), 'Alan T')
    await userEvent.type(
      within(dialog).getByLabelText('E-posta'),
      'alan@ornek.com',
    )
    await click('Ekle')

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    )
    expect(create.bodies).toEqual([
      { fullName: 'Alan T', email: 'alan@ornek.com', role: 'EMPLOYEE' },
    ])
  })

  it('yalnızca değişen bilgiyi günceller', async () => {
    const update = capture('patch', '/users/u2')
    open('/app/team', users, update.handler)

    await click('Düzenle: Grace Hopper')
    await userEvent.type(screen.getByLabelText('Ad soyad'), ' H.')
    await click('Kaydet')

    await waitFor(() => expect(update.bodies).toHaveLength(1))
    expect(update.bodies[0]).toEqual({
      fullName: 'Grace Hopper H.',
      email: 'grace@ornek.com',
    })
  })

  it('devre dışı bırakmayı onayla yapar ve hatayı gösterir', async () => {
    const remove = capture('delete', '/users/u2', () =>
      apiError(409, 'LAST_FOUNDER_PROTECTED'),
    )
    open('/app/team', users, remove.handler)

    await click('Devre dışı bırak: Grace Hopper')
    expect(remove.bodies).toHaveLength(0)
    await click('Devre dışı bırak')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mesaj LAST_FOUNDER_PROTECTED',
    )
  })
})

describe('kategoriler', () => {
  const list = http.get('*/api/categories', () =>
    paginated([category, { id: 'k2', name: 'Eski', isActive: false }]),
  )

  it('oluşturur ve yinelenen ad hatasını gösterir', async () => {
    const create = capture('post', '/categories', () =>
      apiError(409, 'RESOURCE_CONFLICT'),
    )
    open('/app/categories', list, create.handler)

    await click('Yeni kategori')
    await userEvent.type(screen.getByLabelText('Kategori adı'), 'Fatura')
    await click('Ekle')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'mesaj RESOURCE_CONFLICT',
    )
    expect(create.bodies).toEqual([{ name: 'Fatura' }])
  })

  it('düzenler; pasif kategoride pasifleştirme yoktur', async () => {
    const rename = capture('patch', '/categories/k1')
    const remove = capture('delete', '/categories/k1')
    open('/app/categories', list, rename.handler, remove.handler)

    await click('Düzenle: Fatura')
    await userEvent.type(screen.getByLabelText('Kategori adı'), 'lar')
    await click('Kaydet')
    await waitFor(() => expect(rename.bodies).toEqual([{ name: 'Faturalar' }]))

    expect(
      screen.queryByRole('button', { name: 'Pasifleştir: Eski' }),
    ).not.toBeInTheDocument()
    await click('Pasifleştir: Fatura')
    await click('Pasifleştir')
    await waitFor(() => expect(remove.bodies).toHaveLength(1))
  })
})

describe('şirket ayarları', () => {
  const company = {
    id: COMPANY_ID,
    name: 'Acme',
    isActive: true,
    customerAccessMode: 'RESTRICTED',
    autoCloseHours: 24,
  }
  const get = http.get('*/api/companies/:id', () => HttpResponse.json(company))

  it('erişim modunu ve süreyi kaydeder; SITE_ACCOUNT sunmaz', async () => {
    const save = capture('patch', '/companies/:id', () =>
      HttpResponse.json({ ...company, customerAccessMode: 'OPEN' }),
    )
    open('/app/settings', get, save.handler)

    await userEvent.click(
      await screen.findByRole('radio', { name: /Açık \(OPEN\)/ }),
    )
    expect(screen.getAllByRole('radio')).toHaveLength(2)
    const hours = screen.getByLabelText('Otomatik kapatma süresi (saat)')
    await userEvent.clear(hours)
    await userEvent.type(hours, '48')
    await click('Kaydet')

    expect(await screen.findByText('Ayarlar kaydedildi.')).toBeInTheDocument()
    expect(save.bodies).toEqual([
      { name: 'Acme', customerAccessMode: 'OPEN', autoCloseHours: 48 },
    ])
  })

  it('aralık dışı süreyi göndermez', async () => {
    const save = capture('patch', '/companies/:id')
    open('/app/settings', get, save.handler)

    const hours = await screen.findByLabelText('Otomatik kapatma süresi (saat)')
    await userEvent.clear(hours)
    await userEvent.type(hours, '169')
    await click('Kaydet')

    expect(
      await screen.findByText('1 ile 168 arasında bir tam sayı girin.'),
    ).toBeInTheDocument()
    expect(save.bodies).toEqual([])
  })
})
