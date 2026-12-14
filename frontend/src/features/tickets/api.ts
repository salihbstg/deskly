import { sessionClients } from '@/features/auth/clients'
import { api } from '@/lib/api/api'

import type { CreatedTicket, NewTicket } from './types'

/** Dosya varsa multipart (alan adı "files"), yoksa JSON. */
function toBody(ticket: NewTicket, files: File[]) {
  if (!files.length) return ticket
  const form = new FormData()
  form.append('categoryId', ticket.categoryId)
  form.append('subject', ticket.subject)
  form.append('message', ticket.message)
  for (const file of files) form.append('files', file)
  return form
}

export const createCustomerTicket = (ticket: NewTicket, files: File[]) =>
  sessionClients.customer.post<CreatedTicket>('/tickets', toBody(ticket, files))

/**
 * Misafir isteği oturum token'ı taşımaz. Doğrulama token'ı JSON'da gövdede,
 * multipart'ta X-Verification-Token başlığında gider.
 */
export const createGuestTicket = (
  ticket: NewTicket,
  files: File[],
  verificationToken: string,
) =>
  files.length
    ? api.post<CreatedTicket>('/tickets', toBody(ticket, files), {
        headers: { 'X-Verification-Token': verificationToken },
      })
    : api.post<CreatedTicket>('/tickets', { ...ticket, verificationToken })
