import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { useStaffPrincipal } from '@/features/auth/principal'
import { ApiError } from '@/lib/api/api-error'

import { formatDateTime } from '../../format'
import { StatusBadge } from '../../status-badge'
import type { StaffTicketDetail } from '../../types'
import { MessageForm } from '../../message-form'
import { MessageList } from '../message-list'
import { QueryError } from '../../query-error'
import { sendMessage } from '../api'
import { AssignmentHistory } from '../assignment-history'
import { ticketKeys, ticketQuery } from '../queries'
import { TicketActions } from '../ticket-actions'

export function StaffTicketPage() {
  const { ticketId = '' } = useParams()
  const ticket = useQuery(ticketQuery(ticketId))
  // 400: adresteki kimlik geçerli bir UUID değil.
  const missing =
    ticket.error instanceof ApiError &&
    (ticket.error.status === 404 || ticket.error.status === 400)

  return (
    <div className="space-y-4">
      <Button asChild variant="ghost" size="sm">
        <Link to="/app/tickets">
          <ArrowLeft aria-hidden="true" />
          Talepler
        </Link>
      </Button>
      {missing ? (
        <EmptyState title="Talep bulunamadı" />
      ) : ticket.data ? (
        // key: başka talebe geçince taslak ve sonuç bildirimleri taşınmaz.
        <Detail key={ticket.data.id} ticket={ticket.data} />
      ) : ticket.isError ? (
        <QueryError error={ticket.error} onRetry={() => void ticket.refetch()} />
      ) : (
        <LoadingState />
      )}
    </div>
  )
}

function Detail({ ticket }: { ticket: StaffTicketDetail }) {
  const founder = useStaffPrincipal().role === 'FOUNDER'
  const queryClient = useQueryClient()
  const attachments = ticket.messages.flatMap((message) => message.attachments)
  const info = [
    ['Müşteri', ticket.requester.fullName ?? '—'],
    ['E-posta', ticket.requester.email],
    ['Kategori', ticket.category.name],
    ['Atanan', ticket.assignee?.fullName ?? 'Atanmamış'],
    ['Oluşturulma', formatDateTime(ticket.createdAt)],
  ]
  if (ticket.status === 'RESOLVED' && ticket.autoCloseAt) {
    info.push(['Otomatik kapanma', formatDateTime(ticket.autoCloseAt)])
  }

  return (
    <>
      <PageHeader
        title={ticket.subject}
        description={<StatusBadge status={ticket.status} />}
      />
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-label="Yazışma" className="min-w-0 space-y-4">
          <MessageList ticket={ticket} />
          {founder ? (
            <p className="text-sm text-muted-foreground">
              Kurucu hesabı talepleri yalnızca okur; mesaj gönderemez.
            </p>
          ) : (
            <MessageForm
              attachments={attachments}
              submit={(content, files) =>
                sendMessage(ticket.id, content, files)
              }
              refresh={() =>
                queryClient.invalidateQueries({ queryKey: ticketKeys.all })
              }
              closed={
                ticket.status === 'CLOSED' && (
                  <p className="text-sm text-muted-foreground">
                    Talep kapalı; yeni mesaj gönderilemez.
                  </p>
                )
              }
            />
          )}
        </section>
        <aside
          aria-label="Talep bilgileri"
          className="order-first min-w-0 space-y-4 rounded-lg border p-4 lg:order-last"
        >
          <dl className="space-y-2 text-sm">
            {info.map(([term, value]) => (
              <div key={term}>
                <dt className="text-muted-foreground">{term}</dt>
                <dd className="break-words">{value}</dd>
              </div>
            ))}
          </dl>
          {!founder && <TicketActions ticket={ticket} />}
        </aside>
      </div>
      {founder && <AssignmentHistory entries={ticket.assignmentHistory} />}
    </>
  )
}
