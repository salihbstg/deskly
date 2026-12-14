import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'

import { toTicketFilters } from '../filter-params'
import { ticketListQuery } from '../queries'
import { QueryError } from '../../query-error'
import { TicketFilterBar } from '../ticket-filters'
import { TicketList } from '../ticket-list'

export function StaffTicketsPage() {
  const [params, setParams] = useSearchParams()
  const filters = toTicketFilters(params)
  const from = params.get('from')
  const to = params.get('to')
  const badRange = !!from && !!to && from > to
  const tickets = useQuery({
    ...ticketListQuery(filters),
    placeholderData: keepPreviousData,
    enabled: !badRange,
  })

  const update = (values: Record<string, string>) =>
    setParams((current) => {
      const next = new URLSearchParams(current)
      // Filtre değişince ilk sayfaya dönülür.
      next.delete('page')
      for (const [name, value] of Object.entries(values)) {
        if (value) next.set(name, value)
        else next.delete(name)
      }
      return next
    })
  const meta = tickets.data?.meta
  const page = filters.page ?? 1

  return (
    <div className="space-y-4">
      <PageHeader title="Talepler" />
      <TicketFilterBar
        params={params}
        onChange={update}
        onClear={() => setParams({})}
      />

      {badRange ? (
        <p role="alert" className="text-sm text-destructive">
          Bitiş tarihi başlangıç tarihinden önce olamaz.
        </p>
      ) : tickets.isPending ? (
        <LoadingState />
      ) : tickets.isError ? (
        <QueryError
          error={tickets.error}
          onRetry={() => void tickets.refetch()}
        />
      ) : !tickets.data.data.length ? (
        <EmptyState
          title="Talep bulunamadı"
          description="Filtreleri değiştirmeyi deneyin."
          action={
            page > 1 ? (
              <Button variant="outline" onClick={() => update({})}>
                İlk sayfaya dön
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div
          className={tickets.isPlaceholderData ? 'opacity-60' : undefined}
          aria-busy={tickets.isPlaceholderData}
        >
          <TicketList tickets={tickets.data.data} label="Talep listesi" />
        </div>
      )}

      {!badRange && meta && meta.totalPages > 1 && (
        <nav
          aria-label="Sayfalama"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <p className="text-sm text-muted-foreground">
            Sayfa {page} / {meta.totalPages} · {meta.total} talep
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={page <= 1}
              onClick={() => update({ page: String(page - 1) })}
            >
              Önceki
            </Button>
            <Button
              variant="outline"
              disabled={page >= meta.totalPages || tickets.isPlaceholderData}
              onClick={() => update({ page: String(page + 1) })}
            >
              Sonraki
            </Button>
          </div>
        </nav>
      )}
    </div>
  )
}
