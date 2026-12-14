import { sessionClients } from '@/features/auth/clients'
import type { StaffRole } from '@/features/auth/types'
import { getAllPages, type Paginated } from '@/lib/api/pagination'

import type {
  CategoryRef,
  NamedRef,
  StaffTicketDetail,
  StaffTicketSummary,
  TicketFilters,
  TicketStatus,
} from '../types'

const client = sessionClients.staff
const ticketPath = (id: string) => `/tickets/${encodeURIComponent(id)}`

export const listTickets = (filters: TicketFilters, signal?: AbortSignal) =>
  client.get<Paginated<StaffTicketSummary>>('/tickets', {
    query: filters,
    signal,
  })

export const getTicket = (id: string, signal?: AbortSignal) =>
  client.get<StaffTicketDetail>(ticketPath(id), { signal })

export const changeStatus = (id: string, status: TicketStatus) =>
  client.patch(`${ticketPath(id)}/status`, { status })

export const assignTicket = (id: string, employeeId: string) =>
  client.patch(`${ticketPath(id)}/assignment`, { employeeId })

export function sendMessage(id: string, content: string, files: File[]) {
  const path = `${ticketPath(id)}/messages`
  if (!files.length) return client.post(path, { content })
  const form = new FormData()
  form.append('content', content)
  for (const file of files) form.append('files', file)
  return client.post(path, form)
}

export const downloadAttachment = (ticketId: string, attachmentId: string) =>
  client.download(
    `${ticketPath(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`,
  )

export const listCategories = (signal?: AbortSignal) =>
  getAllPages<CategoryRef>(client, '/categories', signal)

/**
 * /users/assignable yalnızca Employee'ye, /users yalnızca Founder'a açıktır.
 */
export async function listEmployees(
  role: StaffRole,
  signal?: AbortSignal,
): Promise<NamedRef[]> {
  if (role === 'EMPLOYEE') return getAllPages<NamedRef>(client, '/users/assignable', signal)
  const users = await getAllPages<NamedRef & { role: StaffRole; isActive: boolean }>(
    client,
    '/users',
    signal,
  )
  return users.filter((user) => user.role === 'EMPLOYEE' && user.isActive)
}
