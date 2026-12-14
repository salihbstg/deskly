import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import { EmptyState } from '@/components/shared/empty-state'
import { LoadingState } from '@/components/shared/loading-state'
import { sessionStore } from '@/features/auth/session-store'
import { ApiError } from '@/lib/api/api-error'
import { cn } from '@/lib/utils'

import { AttachmentDownload } from '../attachment-download'
import { formatDateTime } from '../format'
import { MessageForm } from '../message-form'
import { QueryError } from '../query-error'
import { StatusBadge } from '../status-badge'
import type { CreatedTicket, RequesterMessage } from '../types'
import {
  downloadMyAttachment,
  sendMyMessage,
  type RequesterType,
} from './api'
import { myMessagesQuery, myTicketQuery, requesterKey } from './queries'
import { useCategoryName } from './use-category-name'

interface ConversationProps {
  type: RequesterType
  /** /me'den gelen müşteri veya misafir ticket kimliği. */
  owner: string
  companyId: string
  companyName: string
  ticketId: string
  header: (ticket: CreatedTicket) => ReactNode
  closedHelp?: ReactNode
}

/** Müşteri ve misafirin ortak talep görünümü; oturum istemcisi `type` ile seçilir. */
export function TicketConversation({
  type,
  owner,
  companyId,
  companyName,
  ticketId,
  header,
  closedHelp,
}: ConversationProps) {
  const queryClient = useQueryClient()
  const ticket = useQuery(myTicketQuery(type, owner, ticketId))
  const messages = useQuery(myMessagesQuery(type, owner, ticketId))
  const categoryName = useCategoryName(companyId)

  const error = ticket.error ?? messages.error
  if (error instanceof ApiError && [400, 404].includes(error.status)) {
    return <EmptyState title="Talep bulunamadı" />
  }
  if (!ticket.data || !messages.data) {
    return error ? (
      <QueryError
        error={error}
        onRetry={() => {
          void ticket.refetch()
          void messages.refetch()
        }}
      />
    ) : (
      <LoadingState />
    )
  }
  const { status, categoryId, createdAt } = ticket.data

  return (
    <div className="space-y-4">
      {header(ticket.data)}
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <StatusBadge status={status} />
        {categoryName(categoryId)}
        <span>{formatDateTime(createdAt)}</span>
      </p>
      <Messages
        type={type}
        ticketId={ticketId}
        messages={messages.data}
        // İş kuralı 6.1: çalışan adı yerine şirket adı ve "Agent".
        agentLabel={`${companyName} Agent`}
      />
      {status === 'RESOLVED' && (
        <p className="rounded-md bg-success/10 p-3 text-sm text-success">
          Talebiniz çözüldü olarak işaretlendi. Yanıt yazarsanız yeniden açılır.
        </p>
      )}
      <MessageForm
        onDraftChange={
          type === 'guest' ? sessionStore.keepGuestDraft : undefined
        }
        attachments={messages.data.flatMap((message) => message.attachments)}
        submit={async (content, files) => {
          const token = sessionStore.peek(type)
          try {
            return await sendMyMessage(type, ticketId, content, files)
          } catch (error) {
            // Misafir için kapalı talep erişimi bitirir; nedeni yalnız burada kesindir.
            if (
              type === 'guest' &&
              token &&
              error instanceof ApiError &&
              error.code === 'TICKET_CLOSED'
            ) {
              sessionStore.clearIfCurrent(type, token, 'closed')
            }
            throw error
          }
        }}
        refresh={() =>
          queryClient.invalidateQueries({
            queryKey: requesterKey(type, owner),
          })
        }
        closed={
          status === 'CLOSED' && (
            <div className="space-y-2 text-sm text-muted-foreground">
              <p>Bu talep kapalı; yeni mesaj gönderilemez.</p>
              {closedHelp}
            </div>
          )
        }
      />
    </div>
  )
}

function Messages({
  type,
  ticketId,
  messages,
  agentLabel,
}: {
  type: RequesterType
  ticketId: string
  messages: RequesterMessage[]
  agentLabel: string
}) {
  return (
    <ol aria-label="Mesaj geçmişi" className="space-y-3">
      {messages.map((message) => {
        const mine = message.senderType === 'CUSTOMER'
        return (
          <li
            key={message.id}
            className={cn('flex', mine ? 'justify-end' : 'justify-start')}
          >
            <div
              className={cn(
                'max-w-[85%] min-w-0 space-y-2 rounded-2xl p-3',
                mine
                  ? 'rounded-br-sm bg-primary/10'
                  : 'rounded-bl-sm bg-muted',
              )}
            >
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {mine ? 'Siz' : agentLabel}
                </span>{' '}
                · {formatDateTime(message.createdAt)}
              </p>
              {/* Düz metin olarak basılır; HTML yorumlanmaz. */}
              <p className="text-sm wrap-anywhere whitespace-pre-wrap">
                {message.content}
              </p>
              {message.attachments.length > 0 && (
                <ul aria-label="Ekler" className="space-y-2">
                  {message.attachments.map((attachment) => (
                    <li key={attachment.id} className="min-w-0">
                      <AttachmentDownload
                        attachment={attachment}
                        fetchFile={(id) =>
                          downloadMyAttachment(type, ticketId, id)
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
