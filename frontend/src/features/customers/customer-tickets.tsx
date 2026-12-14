import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { LoadingState } from '@/components/shared/loading-state'
import { Pagination } from '@/components/shared/pagination'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { formatDateTime } from '@/features/tickets/format'
import { QueryError } from '@/features/tickets/query-error'
import { toTicketFilters } from '@/features/tickets/staff/filter-params'
import { ticketListQuery } from '@/features/tickets/staff/queries'
import { STATUS_VALUES, TICKET_STATUSES } from '@/features/tickets/status'
import { StatusBadge } from '@/features/tickets/status-badge'

const ALL = 'all'

/** Müşteri hesabına bağlı talepler; salt okunur. */
export function CustomerTickets({
  customerId,
  email,
}: {
  customerId: string
  email: string
}) {
  const [params, setParams] = useSearchParams()
  const { page = 1, limit, status, subject } = toTicketFilters(params)
  const filtered = !!status || !!subject
  const tickets = useQuery({
    ...ticketListQuery({ customerId, page, limit, status, subject }),
    placeholderData: keepPreviousData,
  })

  const update = (name: string, value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (name !== 'page') next.delete('page')
        if (value) next.set(name, value)
        else next.delete(name)
        return next
      },
      { replace: true },
    )
  // Her tuşta istek atılmaz; arama "Ara" ile uygulanır.
  const search = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = new FormData(event.currentTarget).get('subject')
    update('subject', String(value ?? '').trim())
  }
  const meta = tickets.data?.meta

  return (
    <section aria-labelledby="customer-tickets" className="space-y-3">
      <div className="space-y-1">
        <h2 id="customer-tickets" className="text-lg font-semibold">
          Destek talepleri
        </h2>
        <p className="text-sm text-muted-foreground">
          Bu müşteri hesabına bağlı talepler (salt okunur). Hesap açılmadan önce
          misafir olarak açılanlar burada görünmez;{' '}
          <Link
            to={`/app/tickets?${new URLSearchParams({ email })}`}
            className="text-primary underline underline-offset-4"
          >
            e-posta ile tüm taleplerde arayın
          </Link>
          .
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <form
          // Filtre adresten değişince alan yeni değeri gösterir.
          key={subject ?? ''}
          role="search"
          onSubmit={search}
          className="flex flex-1 items-end gap-2"
        >
          <div className="flex-1 space-y-2">
            <Label htmlFor="ticket-subject">Konu</Label>
            <Input
              id="ticket-subject"
              name="subject"
              maxLength={200}
              defaultValue={subject}
            />
          </div>
          <Button type="submit" variant="outline">
            Ara
          </Button>
        </form>
        <div className="space-y-2 sm:w-44">
          <Label htmlFor="ticket-status">Durum</Label>
          <Select
            value={status ?? ALL}
            onValueChange={(value) =>
              update('status', value === ALL ? '' : value)
            }
          >
            <SelectTrigger id="ticket-status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Tümü</SelectItem>
              {STATUS_VALUES.map((value) => (
                <SelectItem key={value} value={value}>
                  {TICKET_STATUSES[value].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {tickets.isPending ? (
        <LoadingState label="Talepler yükleniyor…" />
      ) : tickets.isError ? (
        <QueryError
          error={tickets.error}
          onRetry={() => void tickets.refetch()}
        />
      ) : !tickets.data.data.length ? (
        <EmptyState
          title={
            filtered || page > 1
              ? 'Eşleşen talep yok'
              : 'Bu müşterinin destek talebi yok'
          }
          action={
            filtered || page > 1 ? (
              <Button variant="outline" onClick={() => setParams({})}>
                Filtreleri temizle
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul
          aria-label="Müşterinin talepleri"
          aria-busy={tickets.isPlaceholderData}
          className="divide-y rounded-lg border"
        >
          {tickets.data.data.map((ticket) => (
            <li key={ticket.id}>
              <Link
                to={`/app/tickets/${ticket.id}`}
                className="flex flex-col items-start gap-2 p-3 transition-colors hover:bg-accent sm:flex-row sm:justify-between sm:gap-4"
              >
                <span className="max-w-full min-w-0 space-y-1">
                  <span className="block font-medium wrap-anywhere">
                    {ticket.subject}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {ticket.category.name} · Açılış:{' '}
                    {formatDateTime(ticket.createdAt)} · Güncelleme:{' '}
                    {formatDateTime(ticket.updatedAt)}
                  </span>
                  <span className="block font-mono text-xs break-all text-muted-foreground">
                    {ticket.id}
                  </span>
                </span>
                <StatusBadge status={ticket.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {meta && (
        <Pagination
          page={page}
          totalPages={meta.totalPages}
          onChange={(next) => update('page', next > 1 ? String(next) : '')}
        />
      )}
    </section>
  )
}
