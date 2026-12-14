import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'

import { ErrorState } from '@/components/shared/error-state'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { ApiError } from '@/lib/api/api-error'

import { publicCompanyQuery } from './queries'
import type { PublicCompany } from './types'

/**
 * Şirket bağlamındaki public sayfaların iskeleti. Şirket yoksa (veya kimlik
 * geçersizse) içerik gösterilmez.
 */
export function CompanyPage({
  companyId,
  title,
  children,
}: {
  companyId: string
  title: string
  /**
   * Şirket okunana kadar `company` undefined'dır; `pending` yükleme veya hata
   * görünümüdür.
   */
  children: (
    company: PublicCompany | undefined,
    pending: ReactNode,
  ) => ReactNode
}) {
  const query = useQuery(publicCompanyQuery(companyId))
  const error = query.error instanceof ApiError ? query.error : null
  const notFound = error?.status === 404 || error?.status === 400

  const pending = query.isError ? (
    <ErrorState
      message={error?.message ?? 'Şirket bilgisi alınamadı.'}
      requestId={error?.requestId ?? undefined}
      onRetry={() => void query.refetch()}
    />
  ) : (
    <LoadingState />
  )

  return (
    <div className="space-y-6">
      <PageHeader title={title} description={query.data?.name} />
      {notFound ? (
        <p role="alert" className="text-sm text-muted-foreground">
          Şirket bulunamadı. Adresi kontrol edin.
        </p>
      ) : (
        children(query.data, pending)
      )}
    </div>
  )
}
