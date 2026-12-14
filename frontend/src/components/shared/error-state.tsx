import { TriangleAlert } from 'lucide-react'

import { Button } from '@/components/ui/button'

interface ErrorStateProps {
  title?: string
  message: string
  /** Destek için gösterilen backend istek kimliği. */
  requestId?: string
  onRetry?: () => void
}

export function ErrorState({
  title = 'Bir sorun oluştu',
  message,
  requestId,
  onRetry,
}: ErrorStateProps) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 p-8 text-center">
      <TriangleAlert aria-hidden="true" className="size-8 text-destructive" />
      <div className="space-y-1">
        <h2 className="font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{message}</p>
        {requestId && (
          <p className="text-xs break-all text-muted-foreground">
            İstek kimliği: {requestId}
          </p>
        )}
      </div>
      {onRetry && (
        <Button variant="outline" onClick={onRetry}>
          Tekrar dene
        </Button>
      )}
    </div>
  )
}
