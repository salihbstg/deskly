import { http, HttpResponse } from 'msw'

import type {
  CreatedTicket,
  RequesterMessage,
} from '@/features/tickets/types'

import { server } from './server'
import { paginated } from './tickets'

export const myTicket = (
  overrides: Partial<CreatedTicket> = {},
): CreatedTicket => ({
  id: 't1',
  categoryId: 'c1',
  subject: 'Fatura hatası',
  status: 'OPEN',
  createdAt: '2026-12-10T09:00:00.000Z',
  ...overrides,
})

export const myMessage = (
  overrides: Partial<RequesterMessage> = {},
): RequesterMessage => ({
  id: 'msg1',
  senderType: 'CUSTOMER',
  content: 'Faturam yanlış görünüyor.',
  createdAt: '2026-12-10T09:00:00.000Z',
  attachments: [],
  ...overrides,
})

/** `state` değiştirilerek sonraki GET yanıtları ayarlanır. */
export function mockRequester(
  initial: { ticket?: CreatedTicket; messages?: RequesterMessage[] } = {},
) {
  const state = {
    ticket: initial.ticket ?? myTicket(),
    messages: initial.messages ?? [myMessage()],
  }
  server.use(
    http.get('*/api/my/tickets', () => paginated([state.ticket])),
    http.get('*/api/my/tickets/:id', () => HttpResponse.json(state.ticket)),
    http.get('*/api/my/tickets/:id/messages', () => paginated(state.messages)),
    http.get('*/api/public/companies/:id/categories', () =>
      HttpResponse.json([{ id: 'c1', name: 'Fatura' }]),
    ),
  )
  return state
}
