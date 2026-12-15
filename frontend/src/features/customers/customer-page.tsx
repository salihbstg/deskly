import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { FormDialog } from '@/components/shared/form-dialog'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { formatDateTime } from '@/features/tickets/format'
import { QueryError } from '@/features/tickets/query-error'
import { ApiError } from '@/lib/api/api-error'

import { customerQuery, type Customer } from './api'
import { CustomerActions } from './customer-actions'
import { CustomerBadges } from './customer-badges'
import { CustomerForm } from './customer-form'
import { CustomerTickets } from './customer-tickets'
import { Notice, type NoticeValue } from './notice'

const back = (
  <Button asChild variant="outline">
    <Link to="/app/customers">Müşterilere dön</Link>
  </Button>
)

export function CustomerPage() {
  const { customerId = '' } = useParams()
  const customer = useQuery(customerQuery(customerId))
  const status =
    customer.error instanceof ApiError ? customer.error.status : null

  // Başka şirketin veya olmayan kayıt: varlığı belli edilmez.
  if (status === 404 || status === 400) {
    return <EmptyState title="Müşteri bulunamadı" action={back} />
  }
  if (customer.data) {
    return <Detail key={customer.data.id} customer={customer.data} />
  }
  return customer.isError ? (
    <QueryError
      error={customer.error}
      onRetry={() => void customer.refetch()}
    />
  ) : (
    <LoadingState />
  )
}

function Detail({ customer }: { customer: Customer }) {
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState<NoticeValue>()
  const rows: [string, string | null][] = [
    ['E-posta', customer.email],
    ['Doğrulama bekleyen adres', customer.pendingEmail],
    ['Kayıt tarihi', formatDateTime(customer.createdAt)],
    [
      'E-posta doğrulaması',
      customer.emailVerifiedAt
        ? formatDateTime(customer.emailVerifiedAt)
        : 'Müşteri henüz giriş bağlantısını kullanmadı',
    ],
    [
      'Onay tarihi',
      customer.approvedAt
        ? formatDateTime(customer.approvedAt)
        : 'Onaylı değil',
    ],
  ]

  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader title={customer.fullName} actions={back} />
      <CustomerBadges customer={customer} />
      <Notice value={notice} />
      <dl className="divide-y rounded-lg border">
        {rows
          .filter(([, value]) => value !== null)
          .map(([term, value]) => (
            <div key={term} className="grid gap-1 p-3 sm:grid-cols-[14rem_1fr]">
              <dt className="text-sm text-muted-foreground">{term}</dt>
              <dd className="text-sm font-medium break-words">{value}</dd>
            </div>
          ))}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setEditing(true)}>
          Düzenle
        </Button>
        <CustomerActions
          customer={customer}
          kinds={[
            customer.approvedAt ? 'revoke' : 'approve',
            customer.isBlocked ? 'unblock' : 'block',
            customer.isActive ? 'deactivate' : 'activate',
            ...(customer.pendingEmail ? (['cancelEmail'] as const) : []),
          ]}
          onResult={setNotice}
        />
      </div>
      <CustomerTickets customerId={customer.id} email={customer.email} />
      {editing && (
        <FormDialog title="Müşteriyi düzenle" onClose={() => setEditing(false)}>
          <CustomerForm
            customer={customer}
            onDone={(message) => {
              setEditing(false)
              setNotice({ ok: message })
            }}
          />
        </FormDialog>
      )}
    </div>
  )
}
