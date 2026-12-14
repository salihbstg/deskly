import { sessionClients } from '@/features/auth/clients'
import { getAllPages, type Paginated } from '@/lib/api/pagination'

import type { CreatedTicket, RequesterMessage } from '../types'

export type RequesterType = 'customer' | 'guest'

const ticketPath = (id: string) => `/my/tickets/${encodeURIComponent(id)}`

/** Liste yalnızca müşteriye açıktır ve yalnızca page/limit kabul eder. */
export const listMyTickets = (page: number, signal?: AbortSignal) =>
  sessionClients.customer.get<Paginated<CreatedTicket>>('/my/tickets', {
    query: { page, limit: 10 },
    signal,
  })

export const getMyTicket = (
  type: RequesterType,
  id: string,
  signal?: AbortSignal,
) => sessionClients[type].get<CreatedTicket>(ticketPath(id), { signal })

export const getMyMessages = (
  type: RequesterType,
  id: string,
  signal?: AbortSignal,
) =>
  getAllPages<RequesterMessage>(
    sessionClients[type],
    `${ticketPath(id)}/messages`,
    signal,
  )

export function sendMyMessage(
  type: RequesterType,
  id: string,
  content: string,
  files: File[],
) {
  const path = `${ticketPath(id)}/messages`
  if (!files.length) return sessionClients[type].post(path, { content })
  const form = new FormData()
  form.append('content', content)
  for (const file of files) form.append('files', file)
  return sessionClients[type].post(path, form)
}

export const downloadMyAttachment = (
  type: RequesterType,
  ticketId: string,
  attachmentId: string,
) =>
  sessionClients[type].download(
    `${ticketPath(ticketId)}/attachments/${encodeURIComponent(attachmentId)}`,
  )
