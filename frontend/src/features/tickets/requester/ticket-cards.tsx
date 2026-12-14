import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'

import { formatDateTime } from '../format'
import { StatusBadge } from '../status-badge'
import type { CreatedTicket } from '../types'
import { useCategoryName } from './use-category-name'

export function TicketCards({
  tickets,
  companyId,
  label,
}: {
  tickets: CreatedTicket[]
  companyId: string
  label: string
}) {
  const categoryName = useCategoryName(companyId)
  return (
    <ul aria-label={label} className="space-y-2">
      {tickets.map((ticket) => (
        <li key={ticket.id}>
          <Link
            to={`/portal/tickets/${ticket.id}`}
            className="flex items-center gap-3 rounded-lg border p-4 transition-colors hover:bg-accent"
          >
            <span className="min-w-0 flex-1 space-y-2">
              <span className="block font-medium wrap-anywhere">
                {ticket.subject}
              </span>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <StatusBadge status={ticket.status} />
                {categoryName(ticket.categoryId)}
                <span>{formatDateTime(ticket.createdAt)}</span>
              </span>
            </span>
            <ChevronRight
              aria-hidden="true"
              className="size-4 shrink-0 text-muted-foreground"
            />
          </Link>
        </li>
      ))}
    </ul>
  )
}
