import { QueryClientProvider, useQuery } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import type { ReactNode } from 'react'
import { describe, expect, it } from 'vitest'

import { createQueryClient } from '@/lib/query/query-client'
import { server } from '@/test/server'
import { signIn } from '@/test/session'

import { createCompany } from './api'
import { publicCompanyQuery } from './queries'

// Tarayıcıdaki gibi: göreli "/api" tabanı, jsdom origin'i üzerinden.
describe('company API', () => {
  it('şirketi TanStack Query ile /api üzerinden okur', async () => {
    const company = { id: 'c1', name: 'Acme', customerAccessMode: 'OPEN' }
    server.use(
      http.get('*/api/public/companies/:companyId', ({ params }) =>
        HttpResponse.json({ ...company, id: params.companyId }),
      ),
    )
    const client = createQueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )

    const { result } = renderHook(() => useQuery(publicCompanyQuery('c1')), {
      wrapper,
    })

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data).toEqual(company)
  })

  it('şirket kaydını hesap oturumuyla POST /companies ile gönderir', async () => {
    const token = signIn('account')
    let body: unknown
    let authorization: string | null = null
    server.use(
      http.post('*/api/companies', async ({ request }) => {
        body = await request.json()
        authorization = request.headers.get('Authorization')
        return HttpResponse.json({ id: 'c2' }, { status: 201 })
      }),
    )
    const input = {
      name: 'Acme',
      founder: { fullName: 'Ada' },
    }

    await expect(createCompany(input)).resolves.toEqual({ id: 'c2' })
    expect(body).toEqual(input)
    expect(authorization).toBe(`Bearer ${token}`)
  })
})
