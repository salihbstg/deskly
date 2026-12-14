import { ErrorState } from '@/components/shared/error-state'

/** Hata ayrıntısı kullanıcıya gösterilmez. */
export function RouteError() {
  return (
    <main className="p-6">
      <ErrorState
        message="Sayfa görüntülenemedi."
        onRetry={() => window.location.reload()}
      />
    </main>
  )
}
