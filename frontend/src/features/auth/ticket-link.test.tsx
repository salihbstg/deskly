import { screen, waitFor } from '@testing-library/react'
import { http } from 'msw'
import { describe, expect, it } from 'vitest'

import { mockCompany } from '@/test/company'
import { renderApp } from '@/test/render-app'
import { mockRequester } from '@/test/requester'
import { server } from '@/test/server'
import { detail, mockStaffLists } from '@/test/tickets'
import {
  COMPANY_ID,
  makeToken,
  mockMe,
  principals,
  signIn,
} from '@/test/session'

const link = (ticketId: string, companyId = COMPANY_ID) =>
  `/c/${companyId}/tickets/${ticketId}`
const login = `/c/${COMPANY_ID}/login`
const savedPath = () =>
  (
    JSON.parse(
      localStorage.getItem('deskly.returnTo.customer') ?? 'null',
    ) as { path: string } | null
  )?.path

async function lands(path: string, expected: string) {
  mockCompany()
  mockRequester()
  const router = renderApp(path)
  await waitFor(() =>
    expect(router.state.location.pathname).toBe(expected),
  )
  return router
}

describe('/c/:companyId/tickets/:ticketId', () => {
  it('müşteri oturumunu portaldaki talebe götürür', async () => {
    signIn('customer')
    mockMe(() => Response.json(principals.customer()))

    await lands(link('t1'), '/portal/tickets/t1')
    expect(
      await screen.findByRole('heading', { name: 'Fatura hatası' }),
    ).toBeInTheDocument()
  })

  it('misafir oturumu yalnızca kendi talebini açar', async () => {
    signIn('guest', makeToken('guest', { sub: 't1' }))
    mockMe(() => Response.json(principals.guest()))

    await lands(link('t1'), '/guest/ticket')
  })

  it('misafirin başka talebi için müşteri girişine gider', async () => {
    signIn('guest', makeToken('guest', { sub: 't1' }))

    await lands(link('t2'), login)
    expect(savedPath()).toBe('/portal/tickets/t2')
  })

  it('oturum yoksa müşteri girişine gider ve dönüş yolunu saklar', async () => {
    await lands(link('t1'), login)
    expect(savedPath()).toBe('/portal/tickets/t1')
  })

  it('personel oturumu müşteri erişimi sayılmaz', async () => {
    signIn('staff')
    await lands(link('t1'), login)
  })

  it('başka şirketin müşteri oturumu kullanılmaz', async () => {
    signIn('customer')
    await lands(link('t1', 'baska'), '/c/baska/login')
  })
})

const savedStaffPath = () =>
  (
    JSON.parse(localStorage.getItem('deskly.returnTo.staff') ?? 'null') as {
      path: string
    } | null
  )?.path

describe('/c/:companyId/staff/tickets/:ticketId', () => {
  const staffLink = (ticketId: string, companyId = COMPANY_ID) =>
    `/c/${companyId}/staff/tickets/${ticketId}`
  const staffLogin = `/c/${COMPANY_ID}/staff-login`

  it('personel oturumunu paneldeki talebe götürür', async () => {
    signIn('staff')
    mockMe(() => Response.json(principals.staff('EMPLOYEE')))
    mockStaffLists()
    server.use(
      http.get('*/api/tickets/:id', () => Response.json(detail({ id: 't1' }))),
    )

    await lands(staffLink('t1'), '/app/tickets/t1')
  })

  it('oturum yoksa personel girişine gider ve dönüş yolunu saklar', async () => {
    await lands(staffLink('t1'), staffLogin)
    expect(savedStaffPath()).toBe('/app/tickets/t1')
  })

  it('müşteri oturumu personel erişimi sayılmaz', async () => {
    signIn('customer')
    await lands(staffLink('t1'), staffLogin)
  })

  it('başka şirketin personel oturumu kullanılmaz', async () => {
    signIn('staff')
    await lands(staffLink('t1', 'baska'), '/c/baska/staff-login')
  })
})

describe('/c/:companyId/guest/tickets/:ticketId', () => {
  const guestLink = (ticketId: string, companyId = COMPANY_ID) =>
    `/c/${companyId}/guest/tickets/${ticketId}`
  const access = `/c/${COMPANY_ID}/access`

  it('bu talebin misafir oturumunu talebe götürür', async () => {
    signIn('guest', makeToken('guest', { sub: 't1' }))
    mockMe(() => Response.json(principals.guest()))

    await lands(guestLink('t1'), '/guest/ticket')
  })

  it('oturum yoksa erişim bağlantısı isteme sayfasına gider', async () => {
    await lands(guestLink('t1'), access)
  })

  it('başka talebin misafir oturumu kullanılmaz', async () => {
    signIn('guest', makeToken('guest', { sub: 't1' }))
    await lands(guestLink('t2'), access)
  })

  it('başka şirket için oturum kullanılmaz', async () => {
    signIn('guest', makeToken('guest', { sub: 't1' }))
    await lands(guestLink('t1', 'baska'), '/c/baska/access')
  })
})

describe('yeni sekmede sessiz oturum', () => {
  it('misafir bildirimi o talebin refresh çereziyle doğrudan açılır', async () => {
    const bodies: unknown[] = []
    server.use(
      http.post('*/api/auth/refresh', async ({ request }) => {
        bodies.push(await request.json())
        return Response.json({
          accessToken: makeToken('guest', { sub: 't1' }),
          tokenType: 'Bearer',
        })
      }),
    )
    mockMe(() => Response.json(principals.guest()))

    await lands(`/c/${COMPANY_ID}/guest/tickets/t1`, '/guest/ticket')
    expect(bodies).toEqual([{ type: 'guest', ticketId: 't1' }])
  })

  it('personel bildirimi yenilemeyle talebe gider', async () => {
    localStorage.setItem('deskly.session.staff', 'u1:u1')
    server.use(
      http.post('*/api/auth/refresh', () =>
        Response.json({
          accessToken: makeToken('staff'),
          tokenType: 'Bearer',
        }),
      ),
      http.get('*/api/tickets/:id', () => Response.json(detail({ id: 't1' }))),
    )
    mockStaffLists()
    mockMe(() => Response.json(principals.staff()))

    await lands(`/c/${COMPANY_ID}/staff/tickets/t1`, '/app/tickets/t1')
  })
})
