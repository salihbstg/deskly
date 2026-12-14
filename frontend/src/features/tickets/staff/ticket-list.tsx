import { Link } from 'react-router'

import { formatDateTime } from '../format'
import { StatusBadge } from '../status-badge'
import type { StaffTicketSummary } from '../types'

/** Tablo yerine liste: dar ekranda yatay kaydırma olmaz. */
export function TicketList({
  tickets,
  label,
}: {
  tickets: StaffTicketSummary[]
  label: string
}) {
  return (
    <ul aria-label={label} className="divide-y rounded-lg border">
      {tickets.map((ticket) => (
        <li key={ticket.id}>
          <Link
            to={`/app/tickets/${ticket.id}`}
            className="flex flex-col items-start gap-2 p-3 transition-colors hover:bg-accent sm:flex-row sm:items-center sm:justify-between sm:gap-4"
          >
            <span className="max-w-full min-w-0 space-y-1">
              <span className="block font-medium wrap-anywhere">
                {ticket.subject}
              </span>
              <span className="block text-xs break-all text-muted-foreground">
                {ticket.requesterEmail} · {ticket.category.name} ·{' '}
                {ticket.assignee?.fullName ?? 'Atanmamış'} ·{' '}
                {formatDateTime(ticket.createdAt)}
              </span>
            </span>
            <StatusBadge status={ticket.status} />
          </Link>
        </li>
      ))}
    </ul>
  )
}
