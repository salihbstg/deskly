import { FileQuestion } from 'lucide-react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { Button } from '@/components/ui/button'

export function NotFoundPage({
  to = '/',
  label = 'Ana sayfaya dön',
}: {
  to?: string
  label?: string
}) {
  return (
    <EmptyState
      icon={FileQuestion}
      title="Sayfa bulunamadı"
      description="Aradığınız adres mevcut değil."
      action={
        <Button asChild variant="outline">
          <Link to={to}>{label}</Link>
        </Button>
      }
    />
  )
}
