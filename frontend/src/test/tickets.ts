import { http, HttpResponse } from 'msw'

import type {
  StaffTicketDetail,
  StaffTicketSummary,
} from '@/features/tickets/types'

import { server } from './server'

export const TICKET_ID = '22222222-2222-4222-8222-222222222222'
export const EMPLOYEE = { id: 'u2', fullName: 'Grace Hopper' }
export const CATEGORY_REF = { id: 'c1', name: 'Fatura', isActive: true }

export const summary = (
  overrides: Partial<StaffTicketSummary> = {},
): StaffTicketSummary => ({
  id: TICKET_ID,
  subject: 'Fatura hatası',
  status: 'OPEN',
  category: CATEGORY_REF,
  requesterEmail: 'musteri@ornek.com',
  assignee: null,
  createdAt: '2026-12-10T09:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
  ...overrides,
})

export const detail = (
  overrides: Partial<StaffTicketDetail> = {},
): StaffTicketDetail => ({
  id: TICKET_ID,
  subject: 'Fatura hatası',
  status: 'OPEN',
  category: CATEGORY_REF,
  requester: {
    email: 'musteri@ornek.com',
    customerId: 'm1',
    fullName: 'Alan Turing',
  },
  assignee: null,
  messages: [
    {
      id: 'msg1',
      senderType: 'CUSTOMER',
      senderEmail: 'musteri@ornek.com',
      sender: null,
      body: 'Faturam yanlış görünüyor.',
      attachments: [
        {
          id: 'a1',
          fileName: 'fatura.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 2000,
        },
      ],
      createdAt: '2026-12-10T09:00:00.000Z',
    },
  ],
  assignmentHistory: [],
  resolvedAt: null,
  autoCloseAt: null,
  closedAt: null,
  createdAt: '2026-12-10T09:00:00.000Z',
  updatedAt: '2026-12-10T09:00:00.000Z',
  ...overrides,
})

export const paginated = <T>(data: T[], meta: Record<string, number> = {}) =>
  HttpResponse.json({
    data,
    meta: { page: 1, limit: 10, total: data.length, totalPages: 1, ...meta },
  })

/** Panel, liste ve filtre seçeneklerinin okuduğu GET'ler. */
export function mockStaffLists(
  respond: (query: URLSearchParams) => Response = () => paginated([summary()]),
) {
  const queries: URLSearchParams[] = []
  server.use(
    http.get('*/api/tickets', ({ request }) => {
      const query = new URL(request.url).searchParams
      queries.push(query)
      return respond(query)
    }),
    http.get('*/api/categories', () => paginated([CATEGORY_REF])),
    http.get('*/api/users/assignable', () => paginated([EMPLOYEE])),
    http.get('*/api/users', () =>
      paginated([{ ...EMPLOYEE, role: 'EMPLOYEE', isActive: true }]),
    ),
  )
  return queries
}
