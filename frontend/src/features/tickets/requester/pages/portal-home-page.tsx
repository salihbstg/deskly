import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { useCustomerPrincipal } from '@/features/auth/principal'

import { QueryError } from '../../query-error'
import type { CreatedTicket } from '../../types'
import { myTicketsQuery } from '../queries'
import { TicketCards } from '../ticket-cards'

const newTicket = (
  <Button asChild>
    <Link to="/portal/tickets/new">
      <Plus aria-hidden="true" />
      Yeni talep oluştur
    </Link>
  </Button>
)

export function PortalHomePage() {
  const { customerId, companyId, companyName, fullName } =
    useCustomerPrincipal()
  // Liste yeniden eskiye sıralıdır; açık talep varsa ilk sayfadadır.
  const tickets = useQuery(myTicketsQuery(customerId, 1))

  const section = (title: string, items: CreatedTicket[]) =>
    items.length > 0 && (
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <TicketCards tickets={items} companyId={companyId} label={title} />
      </section>
    )

  const all = tickets.data?.data ?? []
  const active = all.filter((ticket) => ticket.status !== 'CLOSED')
  const closed = all.filter((ticket) => ticket.status === 'CLOSED')

  return (
    <div className="space-y-6">
      <PageHeader title={`Merhaba, ${fullName}`} description={companyName} />
      {tickets.isPending ? (
        <LoadingState />
      ) : tickets.isError ? (
        <QueryError
          error={tickets.error}
          onRetry={() => void tickets.refetch()}
        />
      ) : !all.length ? (
        <EmptyState
          title="Henüz talebiniz yok"
          description="Yardıma ihtiyacınız olduğunda bir talep oluşturun."
          action={newTicket}
        />
      ) : (
        <>
          {active.length ? (
            <p className="text-sm text-muted-foreground">
              Açık talebiniz kapanmadan yeni talep açılamaz.
            </p>
          ) : (
            newTicket
          )}
          {section('Devam eden talepler', active)}
          {section('Kapanan talepler', closed.slice(0, 3))}
          <Button asChild variant="outline">
            <Link to="/portal/tickets">Tüm taleplerim</Link>
          </Button>
        </>
      )}
    </div>
  )
}
