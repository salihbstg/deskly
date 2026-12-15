import { screen, within } from '@testing-library/react'
import { http } from 'msw'
import { describe, expect, it } from 'vitest'

import type { CompanySessionType, StaffRole } from '@/features/auth/types'
import { mockCompany } from '@/test/company'
import { renderApp } from '@/test/render-app'
import { mockRequester } from '@/test/requester'
import { server } from '@/test/server'
import { COMPANY_ID, mockMe, principals, signIn } from '@/test/session'
import { mockStaffLists, paginated } from '@/test/tickets'

const heading = (name: string) =>
  screen.findByRole('heading', { level: 1, name })

const links = async (label: string) =>
  within(await screen.findByRole('navigation', { name: label }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')])

function open(type: CompanySessionType, path: string, role?: StaffRole) {
  mockStaffLists()
  signIn(type)
  mockMe(() =>
    Response.json(
      type === 'staff' ? principals.staff(role) : principals[type](),
    ),
  )
  return renderApp(path)
}

describe('rol bazlı menüler', () => {
  it('kurucu', async () => {
    open('staff', '/app', 'FOUNDER')
    expect(await links('Ana menü')).toEqual([
      ['Genel Bakış', '/app'],
      ['Talepler', '/app/tickets'],
      ['Müşteriler', '/app/customers'],
      ['Engellenen adresler', '/app/blocked-emails'],
      ['Çalışanlar', '/app/team'],
      ['Kategoriler', '/app/categories'],
      ['Şirket Ayarları', '/app/settings'],
      ['Hesabım', '/app/account'],
    ])
  })

  it('çalışan', async () => {
    open('staff', '/app', 'EMPLOYEE')
    expect(await links('Ana menü')).toEqual([
      ['Genel Bakış', '/app'],
      ['Talepler', '/app/tickets'],
      ['Müşteriler', '/app/customers'],
      ['Engellenen adresler', '/app/blocked-emails'],
      ['Hesabım', '/app/account'],
    ])
  })

  it('müşteri', async () => {
    mockRequester()
    open('customer', '/portal/account')
    expect(await links('Portal menüsü')).toEqual([
      ['Destek Taleplerim', '/portal/tickets'],
      ['Yeni talep', '/portal/tickets/new'],
      ['Hesabım', '/portal/account'],
    ])
    expect(screen.getByRole('button', { name: 'Çıkış yap' })).toBeInTheDocument()
  })

  it('misafirde menü ve talep listesi yoktur', async () => {
    mockRequester()
    open('guest', '/guest/ticket')
    await heading('Destek talebiniz')
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(document.querySelector('a[href^="/portal"]')).toBeNull()
    expect(document.querySelector('a[href^="/app"]')).toBeNull()
    expect(
      screen.getByRole('button', { name: 'Erişimi sonlandır' }),
    ).toBeInTheDocument()
  })

  it('ziyaretçi', async () => {
    renderApp('/')
    expect(await links('Site menüsü')).toEqual([
      ['Anasayfa', '/'],
      ['Giriş yap', '/login'],
      ['Şirket oluştur', '/register'],
    ])
  })
})

describe('erişim durumları', () => {
  it.each(['/app/team', '/app/categories', '/app/settings'])(
    'çalışan %s sayfasını açamaz',
    async (path) => {
      open('staff', path, 'EMPLOYEE')
      expect(
        await screen.findByText('Bu sayfaya yetkiniz yok'),
      ).toBeInTheDocument()
    },
  )

  it.each([
    ['staff', '/app/olmayan', 'Ana menü', '/app'],
    ['customer', '/portal/olmayan', 'Portal menüsü', '/portal'],
  ] as const)('%s 404 sayfası menüyü korur', async (type, path, menu, home) => {
    mockRequester()
    open(type, path)
    expect(
      await screen.findByRole('heading', { name: 'Sayfa bulunamadı' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: menu })).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /dön$/ }).getAttribute('href'),
    ).toBe(home)
  })
})

describe('giriş sayfası', () => {
  it('şirket adresi istemez, e-posta ve parola ister', async () => {
    renderApp('/login')
    expect(await screen.findByLabelText('E-posta')).toBeInTheDocument()
    expect(screen.getByLabelText('Parola')).toBeInTheDocument()
    expect(
      screen.queryByLabelText('Şirket portal adresi'),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: /e-posta bağlantısıyla/ }),
    ).not.toBeInTheDocument()
  })

  it('açık oturumu ve eski giriş adresinden gelene bağlantıyla girişi gösterir', async () => {
    signIn('staff')
    const router = renderApp(`/c/${COMPANY_ID}/staff-login`)
    expect(
      await screen.findByRole('link', { name: 'Personel paneline git' }),
    ).toHaveAttribute('href', '/app')
    expect(
      screen.getByRole('link', { name: /e-posta bağlantısıyla/ }),
    ).toHaveAttribute('href', `/c/${COMPANY_ID}/staff-login/link`)
    expect(router.state.location.pathname).toBe('/login')
  })
})

describe('müşteride yeni talep', () => {
  it('açık talep varken form yerine o talebe bağlantı verir', async () => {
    mockRequester()
    mockCompany()
    server.use(
      http.get('*/api/my/tickets', () =>
        paginated([
          {
            id: 't9',
            categoryId: 'k1',
            subject: 'Açık',
            status: 'OPEN',
            createdAt: '2026-12-10T09:00:00.000Z',
          },
        ]),
      ),
    )
    open('customer', '/portal/tickets/new')
    expect(
      await screen.findByRole('link', { name: 'Açık talebe git' }),
    ).toHaveAttribute('href', '/portal/tickets/t9')
    expect(screen.queryByLabelText('Konu')).not.toBeInTheDocument()
  })
})
