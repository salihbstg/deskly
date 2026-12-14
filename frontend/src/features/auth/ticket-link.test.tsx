import { screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { mockCompany } from '@/test/company'
import { renderApp } from '@/test/render-app'
import { mockRequester } from '@/test/requester'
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
