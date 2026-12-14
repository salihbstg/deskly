import { ErrorState } from '@/components/shared/error-state'
import { ApiError } from '@/lib/api/api-error'

export function QueryError({
  error,
  onRetry,
}: {
  error: Error
  onRetry: () => void
}) {
  const apiError = error instanceof ApiError ? error : null
  return (
    <ErrorState
      message={apiError?.message ?? 'Veriler alınamadı.'}
      requestId={apiError?.requestId ?? undefined}
      onRetry={onRetry}
    />
  )
}
