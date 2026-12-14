import { cn } from '@/lib/utils'

import { formatDateTime } from '../format'
import type { StaffTicketDetail } from '../types'
import { AttachmentDownload } from '../attachment-download'
import { downloadAttachment } from './api'

export function MessageList({ ticket }: { ticket: StaffTicketDetail }) {
  return (
    <ol aria-label="Mesaj geçmişi" className="space-y-3">
      {ticket.messages.map((message, index) => {
        const staff = message.senderType === 'EMPLOYEE'
        const author = staff
          ? (message.sender?.fullName ?? 'Çalışan')
          : (ticket.requester.fullName ??
            message.senderEmail ??
            ticket.requester.email)
        return (
          <li
            key={message.id}
            className={cn(
              'space-y-2 rounded-lg border p-3',
              staff && 'bg-primary/5',
            )}
          >
            <p className="text-xs break-all text-muted-foreground">
              <span className="font-medium text-foreground">{author}</span> ·{' '}
              {staff ? 'Personel' : 'Müşteri'} ·{' '}
              {formatDateTime(message.createdAt)}
              {index === 0 && ' · Talep açıklaması'}
            </p>
            {/* Düz metin olarak basılır; HTML yorumlanmaz. */}
            <p className="text-sm wrap-anywhere whitespace-pre-wrap">
              {message.body}
            </p>
            {message.attachments.length > 0 && (
              <ul aria-label="Ekler" className="flex flex-wrap gap-2">
                {message.attachments.map((attachment) => (
                  <li key={attachment.id} className="max-w-full min-w-0">
                    <AttachmentDownload
                      fetchFile={(id) => downloadAttachment(ticket.id, id)}
                      attachment={attachment}
                    />
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ol>
  )
}
