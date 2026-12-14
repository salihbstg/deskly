import { http, HttpResponse } from 'msw'

import type { CustomerAccessMode } from '@/features/company/types'

import { server } from './server'
import { COMPANY_ID } from './session'

export const CATEGORY = { id: 'k1', name: 'Fatura' }

/** Şirketin public endpoint'lerini yanıtlar. */
export function mockCompany(
  customerAccessMode: CustomerAccessMode = 'OPEN',
  categories = [CATEGORY],
) {
  server.use(
    http.get('*/api/public/companies/:companyId/categories', () =>
      HttpResponse.json(categories),
    ),
    http.get('*/api/public/companies/:companyId', () =>
      HttpResponse.json({
        id: COMPANY_ID,
        name: 'Acme',
        customerAccessMode,
      }),
    ),
  )
}
