import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'

import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { useCustomerPrincipal } from '@/features/auth/principal'

import { createCustomerTicket } from '../api'
import { requesterKey } from '../requester/queries'
import { TicketForm } from '../ticket-form'

export function PortalNewTicketPage() {
  const { companyId, customerId } = useCustomerPrincipal()
  const queryClient = useQueryClient()
  // Hata halinde de yenilenir: yanıt alınamasa da talep oluşmuş olabilir.
  const create: typeof createCustomerTicket = (ticket, files) =>
    createCustomerTicket(ticket, files).finally(
      () =>
        void queryClient.invalidateQueries({
          queryKey: requesterKey('customer', customerId),
        }),
    )

  return (
    <div className="space-y-6">
      <PageHeader title="Yeni talep" />
      <TicketForm
        companyId={companyId}
        create={create}
        errorHelp={({ code }) =>
          code === 'TICKET_ALREADY_ACTIVE' ? (
            <Link
              to="/portal/tickets"
              className="font-medium underline underline-offset-4"
            >
              Taleplerinize gidin
            </Link>
          ) : null
        }
        success={(ticket) => (
          <div role="status" className="space-y-3 text-sm">
            <p className="font-medium">Talebiniz oluşturuldu.</p>
            <p className="break-words">Konu: {ticket.subject}</p>
            <Button asChild variant="outline">
              <Link to="/portal/tickets">Taleplerime git</Link>
            </Button>
          </div>
        )}
      />
    </div>
  )
}
