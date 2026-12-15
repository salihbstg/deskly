import { queryOptions } from '@tanstack/react-query'

import { sessionClients } from '@/features/auth/clients'
import { sessionKey } from '@/features/auth/queries'
import { getAllPages, type Paginated } from '@/lib/api/pagination'

/** GET /customers yanıtındaki müşteri görünümü. */
export interface Customer {
  id: string
  email: string
  pendingEmail: string | null
  fullName: string
  isActive: boolean
  emailVerifiedAt: string | null
  approvedAt: string | null
  approvedById: string | null
  isBlocked: boolean
  createdAt: string
  updatedAt: string
}

export interface BlockedEmail {
  id: string
  email: string
  createdAt: string
}

const client = sessionClients.staff
const path = (id: string) => `/customers/${encodeURIComponent(id)}`

export const customerKeys = {
  all: [...sessionKey('staff'), 'customers'] as const,
  blocked: [...sessionKey('staff'), 'blocked-emails'] as const,
}

// Backend aramayı ve filtreyi desteklemez: tüm sayfalar okunur.
export const customersQuery = () =>
  queryOptions({
    queryKey: [...customerKeys.all, 'list'],
    queryFn: ({ signal }) =>
      getAllPages<Customer>(client, '/customers', signal),
  })

export const customerQuery = (id: string) =>
  queryOptions({
    queryKey: [...customerKeys.all, 'detail', id],
    queryFn: ({ signal }) => client.get<Customer>(path(id), { signal }),
  })

export const blockedEmailsQuery = (page: number) =>
  queryOptions({
    queryKey: [...customerKeys.blocked, page],
    queryFn: ({ signal }) =>
      client.get<Paginated<BlockedEmail>>('/blocked-emails', {
        query: { page, limit: 20 },
        signal,
      }),
  })

export const createCustomer = (body: { email: string; fullName: string }) =>
  client.post<Customer>('/customers', body)
export const updateCustomer = (
  id: string,
  body: { email?: string; fullName?: string },
) => client.patch<Customer>(path(id), body)
export const approveCustomer = (id: string) =>
  client.post(`${path(id)}/approval`)
export const revokeApproval = (id: string) =>
  client.delete(`${path(id)}/approval`)
export const blockCustomer = (id: string) => client.post(`${path(id)}/block`)
export const unblockCustomer = (id: string) =>
  client.delete(`${path(id)}/block`)
/** Üyeliği yalnızca bu şirkette kapatır; kayıt ve talepler kalır. */
export const deactivateCustomer = (id: string) => client.delete(path(id))
export const activateCustomer = (id: string) =>
  client.post<Customer>(`${path(id)}/activate`)
export const blockEmail = (email: string) =>
  client.post<BlockedEmail>('/blocked-emails', { email })
export const unblockEmail = (id: string) =>
  client.delete(`/blocked-emails/${encodeURIComponent(id)}`)
