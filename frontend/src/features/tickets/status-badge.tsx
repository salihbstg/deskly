import { Badge } from '@/components/ui/badge'

import { TICKET_STATUSES } from './status'
import type { TicketStatus } from './types'

export function StatusBadge({ status }: { status: TicketStatus }) {
  const { label, variant, icon: Icon } = TICKET_STATUSES[status]
  return (
    <Badge variant={variant}>
      <Icon aria-hidden="true" />
      {label}
    </Badge>
  )
}
