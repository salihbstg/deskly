import { Badge } from '@/components/ui/badge'

import type { Customer } from './api'

export function CustomerBadges({ customer }: { customer: Customer }) {
  return (
    <span className="flex flex-wrap gap-1">
      {customer.isBlocked && <Badge variant="destructive">Engelli</Badge>}
      {!customer.isActive && <Badge variant="secondary">Devre dışı</Badge>}
      {customer.approvedAt ? (
        <Badge variant="success">Onaylı</Badge>
      ) : (
        <Badge variant="warning">Onay bekliyor</Badge>
      )}
      {!customer.emailVerifiedAt && (
        <Badge variant="outline">E-posta doğrulanmadı</Badge>
      )}
    </span>
  )
}
