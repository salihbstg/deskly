import { useQueries, useQuery } from '@tanstack/react-query'
import { Ticket, UserX, UsersRound, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useStaffPrincipal } from '@/features/auth/principal'

import { STATUS_VALUES, TICKET_STATUSES } from '../../status'
import type { TicketFilters } from '../../types'
import { employeesQuery, ticketListQuery } from '../queries'
import { QueryError } from '../../query-error'
import { TicketList } from '../ticket-list'

export function StaffDashboardPage() {
  const { role, userId } = useStaffPrincipal()
  const founder = role === 'FOUNDER'
  // İstatistik endpoint'i yoktur; sayılar listenin meta.total değeridir.
  const cards = [
    { label: 'Toplam talep', icon: Ticket, query: {} as Record<string, string> },
    ...STATUS_VALUES.map((status) => ({
      label: TICKET_STATUSES[status].label,
      icon: TICKET_STATUSES[status].icon,
      query: { status } as Record<string, string>,
    })),
    ...(founder
      ? [
          {
            label: 'Atanmamış (tüm durumlar)',
            icon: UserX,
            query: { assigneeId: 'none' } as Record<string, string>,
          },
        ]
      : []),
  ]
  const counts = useQueries({
    queries: cards.map(({ query }) =>
      ticketListQuery({ ...(query as TicketFilters), limit: 1 }),
    ),
  })
  const employees = useQuery({
    ...employeesQuery('FOUNDER'),
    enabled: founder,
  })
  const failed = [...counts, employees].find((count) => count.isError)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Genel Bakış"
        description={
          founder
            ? 'Şirketinizin destek talepleri (salt okunur).'
            : 'Destek taleplerine genel bakış.'
        }
        actions={
          <Button asChild variant="outline">
            <Link to="/app/tickets">Tüm talepler</Link>
          </Button>
        }
      />

      {failed ? (
        <QueryError
          error={failed.error!}
          onRetry={() => {
            counts.forEach((count) => void count.refetch())
            if (founder) void employees.refetch()
          }}
        />
      ) : (
        <ul
          aria-label="Talep sayıları"
          className="grid grid-cols-2 gap-3 lg:grid-cols-4"
        >
          {cards.map(({ label, icon, query }, index) => (
            <Stat
              key={label}
              label={label}
              icon={icon}
              to={`/app/tickets?${new URLSearchParams(query)}`}
              value={counts[index].data?.meta.total}
            />
          ))}
          {founder && (
            <Stat
              label="Aktif çalışan"
              icon={UsersRound}
              to="/app/team"
              value={employees.data?.length}
            />
          )}
        </ul>
      )}

      {!founder && (
        <RecentTickets
          title="Bana atanan son talepler"
          filters={{ assigneeId: userId, limit: 5 }}
          empty="Size atanmış talep yok"
        />
      )}
      <RecentTickets
        title="Son talepler"
        filters={{ limit: 5 }}
        empty="Henüz talep yok"
      />
    </div>
  )
}

function Stat({
  label,
  icon: Icon,
  to,
  value,
}: {
  label: string
  icon: LucideIcon
  to: string
  value: number | undefined
}) {
  return (
    <li>
      <Link
        to={to}
        className="block h-full space-y-2 rounded-lg border p-4 transition-colors hover:bg-accent"
      >
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          {label}
        </span>
        {value === undefined ? (
          <Skeleton className="h-8 w-12" />
        ) : (
          <span className="block text-2xl font-semibold tabular-nums">
            {value}
          </span>
        )}
      </Link>
    </li>
  )
}

function RecentTickets({
  title,
  filters,
  empty,
}: {
  title: string
  filters: TicketFilters
  empty: string
}) {
  const tickets = useQuery(ticketListQuery(filters))
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {tickets.isPending ? (
        <LoadingState />
      ) : tickets.isError ? (
        <QueryError
          error={tickets.error}
          onRetry={() => void tickets.refetch()}
        />
      ) : tickets.data.data.length ? (
        <TicketList tickets={tickets.data.data} label={title} />
      ) : (
        <EmptyState title={empty} />
      )}
    </section>
  )
}
