import { queryOptions } from '@tanstack/react-query'

import { sessionKey } from '@/features/auth/queries'

import {
  getMyMessages,
  getMyTicket,
  listMyTickets,
  type RequesterType,
} from './api'

/**
 * Sahip kimliği anahtara girer: başka hesabın veya talebin cache'i hiçbir
 * koşulda gösterilmez. Oturum değişince sessionKey altındakiler silinir.
 */
export const requesterKey = (type: RequesterType, owner: string) =>
  [...sessionKey(type), 'my-tickets', owner] as const

export const myTicketsQuery = (owner: string, page: number) =>
  queryOptions({
    queryKey: [...requesterKey('customer', owner), 'list', page],
    queryFn: ({ signal }) => listMyTickets(page, signal),
  })

export const myTicketQuery = (type: RequesterType, owner: string, id: string) =>
  queryOptions({
    queryKey: [...requesterKey(type, owner), 'detail', id],
    queryFn: ({ signal }) => getMyTicket(type, id, signal),
  })

export const myMessagesQuery = (
  type: RequesterType,
  owner: string,
  id: string,
) =>
  queryOptions({
    queryKey: [...requesterKey(type, owner), 'messages', id],
    queryFn: ({ signal }) => getMyMessages(type, id, signal),
  })
