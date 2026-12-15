import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { describe, expect, it } from 'vitest'

import type { CompanySessionType } from '@/features/auth/types'
import { mockCompany } from '@/test/company'
import { mockRequester } from '@/test/requester'
import { renderApp } from '@/test/render-app'
import { server } from '@/test/server'
import { mockMe, principals, signIn } from '@/test/session'
import { detail, mockStaffLists, TICKET_ID } from '@/test/tickets'

/** Korumalı alanlar için ilgili oturumu açar. */
const open = (path: string) => {
  const areas: [string, CompanySessionType][] = [
    ['/app', 'staff'],
    ['/portal', 'customer'],
    ['/guest', 'guest'],
  ]
  mockCompany()
  mockStaffLists()
  mockRequester()
  server.use(
    http.get('*/api/tickets/:id', () => Response.json(detail())),
  )
  const type = areas.find(([prefix]) => path.startsWith(prefix))?.[1]
  if (type) {
    signIn(type)
    mockMe(() => Response.json(principals[type]()))
  }
  return renderApp(path)
}
const heading = (name: string) =>
  screen.findByRole('heading', { level: 1, name })

describe('route haritası', () => {
  it.each([
    ['/', 'Müşteri desteğinizi tek yerden yönetin'],
    ['/register', 'Şirket oluştur'],
    ['/login', 'Giriş yap'],
    ['/auth/verify', 'Giriş doğrulama'],
    ['/ticket-access', 'Talep erişimi'],
    ['/tickets/new', 'Yeni destek talebi'],
    ['/email-change', 'E-posta değişikliği'],
    ['/account/register', 'Hesap oluştur'],
    ['/account/login', 'Giriş yap'],
    ['/account/email-change', 'Hesap e-postası'],
    ['/account/forgot-password', 'Parolamı unuttum'],
    ['/account/setup', 'Parola belirleyin'],
    ['/account/reset-password', 'Parolayı yenileyin'],
    // Oturum yokken girişe yönlenir.
    ['/account', 'Giriş yap'],
    ['/c/abc/login', 'Giriş yap'],
    ['/c/abc/login/link', 'Müşteri girişi'],
    ['/c/abc/staff-login', 'Giriş yap'],
    ['/c/abc/staff-login/link', 'Personel girişi'],
    ['/c/abc/new-ticket', 'Adres doğrulama'],
    // Backend bildirim e-postalarının kullandığı iki yol.
    ['/c/abc/access', 'Erişim bağlantısı'],
    // Oturum yokken merkezi girişe yönlenir.
    ['/c/abc/tickets/1', 'Giriş yap'],
    ['/app', 'Genel Bakış'],
    ['/app/tickets', 'Talepler'],
    [`/app/tickets/${TICKET_ID}`, 'Fatura hatası'],
    ['/portal/tickets/new', 'Yeni talep'],
    ['/guest/ticket', 'Destek talebiniz'],
  ])('%s → %s', async (path, title) => {
    open(path)
    expect(await heading(title)).toBeInTheDocument()
  })

  it('/portal müşteri ana sayfasını açar', async () => {
    open('/portal')
    expect(await heading('Merhaba, Ada Lovelace')).toBeInTheDocument()
  })

  it('bilinmeyen adres bulunamadı sayfasını gösterir', async () => {
    open('/olmayan')
    expect(
      await screen.findByRole('heading', { name: 'Sayfa bulunamadı' }),
    ).toBeInTheDocument()
  })

  it('personel mobil menüsü açılır ve seçimden sonra kapanır', async () => {
    const router = open('/app')
    await userEvent.click(
      await screen.findByRole('button', { name: 'Menüyü aç' }),
    )
    const dialog = screen.getByRole('dialog', { name: 'Deskly' })
    await userEvent.click(
      dialog.querySelector<HTMLAnchorElement>('a[href="/app/team"]')!,
    )
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/app/team'),
    )
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
