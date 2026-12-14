import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router'

import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { useCustomerPrincipal } from '@/features/auth/principal'

import { TicketConversation } from '../ticket-conversation'

export function PortalTicketPage() {
  const { customerId, companyId, companyName } = useCustomerPrincipal()
  // Yetki kanıtı değildir: backend sahipliği denetler ve 404 döner.
  const { ticketId = '' } = useParams()

  return (
    <div className="space-y-4">
      <Button asChild variant="ghost" size="sm">
        <Link to="/portal/tickets">
          <ArrowLeft aria-hidden="true" />
          Taleplerim
        </Link>
      </Button>
      <TicketConversation
        // key: başka talebe geçince taslak taşınmaz.
        key={ticketId}
        type="customer"
        owner={customerId}
        companyId={companyId}
        companyName={companyName}
        ticketId={ticketId}
        header={(ticket) => <PageHeader title={ticket.subject} />}
        closedHelp={
          <Link
            to="/portal/tickets/new"
            className="font-medium text-primary underline underline-offset-4"
          >
            Yeni talep oluştur
          </Link>
        }
      />
    </div>
  )
}
