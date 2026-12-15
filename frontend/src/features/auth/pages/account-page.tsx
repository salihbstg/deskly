import { PageHeader } from '@/components/shared/page-header'

import { useCustomerPrincipal, useStaffPrincipal } from '../principal'
import { SessionList } from '../session-list'

const ROLES = { FOUNDER: 'Kurucu', EMPLOYEE: 'Çalışan' }

function Account({
  type,
  rows,
  note,
}: {
  type: 'staff' | 'customer'
  rows: [string, string][]
  note: string
}) {
  return (
    <div className="max-w-xl space-y-6">
      <PageHeader title="Hesabım" />
      <dl className="divide-y rounded-lg border">
        {rows.map(([term, value]) => (
          <div key={term} className="grid gap-1 p-3 sm:grid-cols-[10rem_1fr]">
            <dt className="text-sm text-muted-foreground">{term}</dt>
            <dd className="text-sm font-medium break-words">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-sm text-muted-foreground">{note}</p>
      <SessionList type={type} />
    </div>
  )
}

export function StaffAccountPage() {
  const { fullName, email, companyName, role } = useStaffPrincipal()
  return (
    <Account
      type="staff"
      rows={[
        ['Ad soyad', fullName],
        ['E-posta', email],
        ['Şirket', companyName],
        ['Rol', ROLES[role]],
      ]}
      note={
        role === 'FOUNDER'
          ? 'Ad ve e-posta bilgilerini Çalışanlar ekranından güncelleyebilirsiniz.'
          : 'Bilgilerinizin değişmesi için şirket kurucusuna başvurun.'
      }
    />
  )
}

export function CustomerAccountPage() {
  const { fullName, email, companyName } = useCustomerPrincipal()
  return (
    <Account
      type="customer"
      rows={[
        ['Ad soyad', fullName],
        ['E-posta', email],
        ['Şirket', companyName],
      ]}
      note="Bilgilerinizin değişmesi için şirketin destek ekibine başvurun."
    />
  )
}
