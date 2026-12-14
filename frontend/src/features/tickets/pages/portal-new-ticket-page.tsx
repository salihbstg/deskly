import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { useCustomerPrincipal } from '@/features/auth/principal'

import { createCustomerTicket } from '../api'
import { myTicketsQuery, requesterKey } from '../requester/queries'
import { TicketForm } from '../ticket-form'

export function PortalNewTicketPage() {
  const { companyId, customerId } = useCustomerPrincipal()
  const queryClient = useQueryClient()
  // Liste yeniden eskiye sıralıdır; açık talep varsa ilk sayfadadır.
  // Okunamazsa form gösterilir: kuralı zaten backend uygular.
  const tickets = useQuery({ ...myTicketsQuery(customerId, 1), retry: false })
  const active = tickets.data?.data.find((ticket) => ticket.status !== 'CLOSED')
  // Gönderimden sonra liste yeni talebi içerir; form sonucunu gösterebilsin.
  const [submitted, setSubmitted] = useState(false)
  // Hata halinde de yenilenir: yanıt alınamasa da talep oluşmuş olabilir.
  const create: typeof createCustomerTicket = (ticket, files) => {
    setSubmitted(true)
    return createCustomerTicket(ticket, files).finally(
      () =>
        void queryClient.invalidateQueries({
          queryKey: requesterKey('customer', customerId),
        }),
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Yeni talep" />
      {/* Gönderimden sonra form sökülmez; sonucu kendisi gösterir. */}
      {!submitted && tickets.isLoading ? (
        <LoadingState />
      ) : !submitted && active ? (
        <EmptyState
          title="Açık bir talebiniz var"
          description="Açık talebiniz kapanmadan yeni talep açılamaz."
          action={
            <Button asChild variant="outline">
              <Link to={`/portal/tickets/${active.id}`}>Açık talebe git</Link>
            </Button>
          }
        />
      ) : (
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
      )}
    </div>
  )
}
