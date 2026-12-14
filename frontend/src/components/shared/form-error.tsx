import type { ReactNode } from 'react'

import { ApiError } from '@/lib/api/api-error'

/** Gönderim hatası: backend mesajı, bekleme bilgisi ve istek kimliği. */
export function FormError({
  error,
  children,
}: {
  error: Error | null
  children?: ReactNode
}) {
  if (!error) return null
  const apiError = error instanceof ApiError ? error : null

  return (
    <div
      role="alert"
      className="space-y-1 rounded-md border border-destructive/25 bg-destructive/10 p-3 text-sm text-destructive"
    >
      <p>{apiError?.message ?? 'İşlem tamamlanamadı.'}</p>
      {apiError?.status === 429 && (
        <p>
          {apiError.retryAfter
            ? `${apiError.retryAfter} saniye sonra tekrar deneyin.`
            : 'Bir süre bekleyip tekrar deneyin.'}
        </p>
      )}
      {children}
      {apiError?.requestId && (
        <p className="text-xs break-all text-muted-foreground">
          İstek kimliği: {apiError.requestId}
        </p>
      )}
    </div>
  )
}
