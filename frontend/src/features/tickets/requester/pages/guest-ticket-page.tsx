import { Link } from 'react-router'

import { PageHeader } from '@/components/shared/page-header'
import { useGuestPrincipal } from '@/features/auth/principal'

import { TicketConversation } from '../ticket-conversation'

export function GuestTicketPage() {
  // Talep kimliği yalnızca GET /me yanıtından alınır.
  const { ticketId, companyId, companyName } = useGuestPrincipal()

  return (
    <div className="space-y-4">
      <PageHeader title="Destek talebiniz" description={companyName} />
      <TicketConversation
        key={ticketId}
        type="guest"
        owner={ticketId}
        companyId={companyId}
        companyName={companyName}
        ticketId={ticketId}
        header={(ticket) => (
          <h2 className="text-lg font-semibold wrap-anywhere">
            {ticket.subject}
          </h2>
        )}
        closedHelp={
          <Link
            to={`/c/${companyId}`}
            className="font-medium text-primary underline underline-offset-4"
          >
            Destek portalına dön
          </Link>
        }
      />
    </div>
  )
}
