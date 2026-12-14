import { Construction } from 'lucide-react'

import { EmptyState } from '@/components/shared/empty-state'
import { PageHeader } from '@/components/shared/page-header'

/** Geçici: ilgili özellik geliştirildiğinde gerçek sayfayla değiştirilir. */
export function PlaceholderPage({ title }: { title: string }) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} />
      <EmptyState icon={Construction} title="Bu sayfa henüz hazır değil" />
    </div>
  )
}
