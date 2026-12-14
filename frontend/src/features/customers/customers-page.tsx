import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { FormDialog } from '@/components/shared/form-dialog'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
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
import { useStaffPrincipal } from '@/features/auth/principal'
import { publicCompanyQuery } from '@/features/company/queries'
import { formatDateTime } from '@/features/tickets/format'
import { QueryError } from '@/features/tickets/query-error'

import { customersQuery, type Customer } from './api'
import { CustomerActions } from './customer-actions'
import { CustomerBadges } from './customer-badges'
import { CustomerForm } from './customer-form'
import { Notice, type NoticeValue } from './notice'

const PAGE_SIZE = 20

const FILTERS: Record<
  string,
  { label: string; match: (customer: Customer) => boolean }
> = {
  all: { label: 'Tümü', match: () => true },
  pending: { label: 'Onay bekleyen', match: (c) => !c.approvedAt },
  approved: { label: 'Onaylı', match: (c) => !!c.approvedAt },
  blocked: { label: 'Engelli', match: (c) => c.isBlocked },
  unverified: {
    label: 'E-postası doğrulanmamış',
    match: (c) => !c.emailVerifiedAt,
  },
}

const MODE_NOTES: Partial<Record<string, string>> = {
  RESTRICTED:
    'Erişim modu kısıtlı: yalnızca onaylı müşteriler, e-postalarıyla giriş yaparak talep açabilir.',
  OPEN: 'Erişim modu açık: müşteriler onay beklemeden talep açabilir. Misafirler de talep açabilir; misafirler bu listede yer almaz.',
}

/** Ad Türkçe kurallarla, adres (ASCII) düz küçük harfle aranır. */
const matches = (customer: Customer, search: string) =>
  customer.fullName
    .toLocaleLowerCase('tr')
    .includes(search.toLocaleLowerCase('tr')) ||
  customer.email.includes(search.toLowerCase())

export function CustomersPage() {
  const { companyId } = useStaffPrincipal()
  const company = useQuery(publicCompanyQuery(companyId))
  const customers = useQuery(customersQuery())
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const [notice, setNotice] = useState<NoticeValue>()

  const search = params.get('q') ?? ''
  const requested = params.get('status') ?? 'all'
  const status = Object.hasOwn(FILTERS, requested) ? requested : 'all'
  const found = (customers.data ?? []).filter(
    (customer) =>
      FILTERS[status].match(customer) && matches(customer, search.trim()),
  )
  const totalPages = Math.max(1, Math.ceil(found.length / PAGE_SIZE))
  // Filtrelenen liste kısalınca son sayfada kalınır.
  const page = Math.min(
    Math.max(1, Math.trunc(Number(params.get('page')) || 1)),
    totalPages,
  )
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
  const add = (
    <Button onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" />
      Yeni müşteri
    </Button>
  )
  const note = company.data && MODE_NOTES[company.data.customerAccessMode]

  return (
    <div className="space-y-4">
      <PageHeader title="Müşteriler" description={note} actions={add} />
      <Notice value={notice} />

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="flex-1 space-y-2">
          <Label htmlFor="search">Ara</Label>
          <Input
            id="search"
            type="search"
            placeholder="Ad veya e-posta"
            value={search}
            onChange={(event) => update('q', event.target.value)}
          />
        </div>
        <div className="space-y-2 sm:w-56">
          <Label htmlFor="status">Durum</Label>
          <Select
            value={status}
            onValueChange={(value) =>
              update('status', value === 'all' ? '' : value)
            }
          >
            <SelectTrigger id="status" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(FILTERS).map(([value, { label }]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {customers.isPending ? (
        <LoadingState />
      ) : customers.isError ? (
        <QueryError
          error={customers.error}
          onRetry={() => void customers.refetch()}
        />
      ) : !customers.data.length ? (
        <EmptyState
          title="Henüz müşteri yok"
          description="Eklediğiniz müşteriler onaylı başlar."
          action={add}
        />
      ) : !found.length ? (
        <EmptyState
          title="Eşleşen müşteri yok"
          description="Aramayı veya filtreyi değiştirin."
          action={
            <Button variant="outline" onClick={() => setParams({})}>
              Filtreleri temizle
            </Button>
          }
        />
      ) : (
        <ul aria-label="Müşteri listesi" className="divide-y rounded-lg border">
          {found
            .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
            .map((customer) => (
              <li
                key={customer.id}
                className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/app/customers/${customer.id}`}
                      className="font-medium wrap-anywhere underline-offset-4 hover:underline"
                    >
                      {customer.fullName}
                    </Link>
                    <CustomerBadges customer={customer} />
                  </p>
                  <p className="text-xs break-all text-muted-foreground">
                    {customer.email} · Kayıt:{' '}
                    {formatDateTime(customer.createdAt)}
                  </p>
                </div>
                {!customer.approvedAt && (
                  <CustomerActions
                    customer={customer}
                    kinds={['approve']}
                    onResult={setNotice}
                  />
                )}
              </li>
            ))}
        </ul>
      )}
      <Pagination
        page={page}
        totalPages={totalPages}
        onChange={(next) => update('page', next > 1 ? String(next) : '')}
      />

      {adding && (
        <FormDialog
          title="Yeni müşteri"
          description="Personelin eklediği müşteri onaylı başlar."
          onClose={() => setAdding(false)}
        >
          <CustomerForm
            onDone={(message) => {
              setAdding(false)
              setNotice({ ok: message })
            }}
          />
        </FormDialog>
      )}
    </div>
  )
}
