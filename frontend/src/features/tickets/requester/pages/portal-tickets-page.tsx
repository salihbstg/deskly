import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { useCustomerPrincipal } from '@/features/auth/principal'

import { QueryError } from '../../query-error'
import { myTicketsQuery } from '../queries'
import { TicketCards } from '../ticket-cards'

export function PortalTicketsPage() {
  const { customerId, companyId } = useCustomerPrincipal()
  const [params, setParams] = useSearchParams()
  const requested = Number(params.get('page'))
  const page = Number.isInteger(requested) && requested > 1 ? requested : 1
  const tickets = useQuery({
    ...myTicketsQuery(customerId, page),
    placeholderData: keepPreviousData,
  })
  const go = (next: number) =>
    setParams(next > 1 ? { page: String(next) } : {})
  const meta = tickets.data?.meta

  return (
    <div className="space-y-4">
      <PageHeader title="Taleplerim" />
      {tickets.isPending ? (
        <LoadingState />
      ) : tickets.isError ? (
        <QueryError
          error={tickets.error}
          onRetry={() => void tickets.refetch()}
        />
      ) : !tickets.data.data.length ? (
        <EmptyState
          title="Talep bulunamadı"
          action={
            page > 1 ? (
              <Button variant="outline" onClick={() => go(1)}>
                İlk sayfaya dön
              </Button>
            ) : undefined
          }
        />
      ) : (
        <TicketCards
          tickets={tickets.data.data}
          companyId={companyId}
          label="Talep listesi"
        />
      )}
      {meta && meta.totalPages > 1 && (
        <nav
          aria-label="Sayfalama"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <p className="text-sm text-muted-foreground">
            Sayfa {page} / {meta.totalPages}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={page <= 1}
              onClick={() => go(page - 1)}
            >
              Önceki
            </Button>
            <Button
              variant="outline"
              disabled={page >= meta.totalPages || tickets.isPlaceholderData}
              onClick={() => go(page + 1)}
            >
              Sonraki
            </Button>
          </div>
        </nav>
      )}
    </div>
  )
}
