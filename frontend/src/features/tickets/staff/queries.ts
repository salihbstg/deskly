import { queryOptions } from '@tanstack/react-query'

import { sessionKey } from '@/features/auth/queries'
import type { StaffRole } from '@/features/auth/types'

import type { TicketFilters } from '../types'
import { getTicket, listCategories, listEmployees, listTickets } from './api'

/** Oturum değişince silinsin diye hepsi sessionKey ile başlar. */
export const ticketKeys = {
  all: [...sessionKey('staff'), 'tickets'] as const,
  list: (filters: TicketFilters) =>
    [...ticketKeys.all, 'list', filters] as const,
  detail: (id: string) => [...ticketKeys.all, 'detail', id] as const,
}

export const ticketListQuery = (filters: TicketFilters) =>
  queryOptions({
    queryKey: ticketKeys.list(filters),
    queryFn: ({ signal }) => listTickets(filters, signal),
  })

export const ticketQuery = (id: string) =>
  queryOptions({
    queryKey: ticketKeys.detail(id),
    queryFn: ({ signal }) => getTicket(id, signal),
  })

export const categoriesQuery = () =>
  queryOptions({
    queryKey: [...sessionKey('staff'), 'categories'],
    queryFn: ({ signal }) => listCategories(signal),
  })

export const employeesQuery = (role: StaffRole) =>
  queryOptions({
    queryKey: [...sessionKey('staff'), 'employees', role],
    queryFn: ({ signal }) => listEmployees(role, signal),
  })
