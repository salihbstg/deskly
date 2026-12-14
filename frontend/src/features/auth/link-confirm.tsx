import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useRef, type ReactNode } from 'react'

import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api/api-error'

interface LinkConfirmProps {
  title: string
  description: string
  actionLabel: string
  /** Bağlantıda token yoksa null. */
  token: string | null
  /** Token'ı tüketir. Yalnızca kullanıcı düğmeye bastığında çağrılır. */
  action: (token: string) => Promise<void>
  /** Sayfa hâlâ açıksa çalışır (ör. yönlendirme). */
  onDone?: () => void
  success?: ReactNode
}

export function LinkConfirm({
  title,
  description,
  actionLabel,
  token,
  action,
  onDone,
  success,
}: LinkConfirmProps) {
  const mutation = useMutation({ mutationFn: action })
  // isPending bir sonraki render'da güncellenir; çift tıklamayı bu engeller.
  const started = useRef(false)

  const confirm = (value: string) => {
    if (started.current) return
    started.current = true
    mutation.mutate(value, {
      onSuccess: onDone,
      onError: () => {
        started.current = false
      },
    })
  }

  const error = mutation.error
  const linkInvalid =
    error instanceof ApiError && error.code === 'VERIFICATION_LINK_INVALID'

  return (
    <div className="space-y-6">
      <PageHeader title={title} />
      {!token ? (
        <p role="alert" className="text-sm text-muted-foreground">
          Bağlantı eksik veya hatalı. E-postanızdaki bağlantıyı yeniden açın.
        </p>
      ) : mutation.isSuccess ? (
        <div role="status" className="text-sm">
          {success}
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">{description}</p>
          {error && (
            <div role="alert" className="text-sm text-destructive">
              <p>{error.message}</p>
              {linkInvalid && <p>Yeni bir bağlantı isteyin.</p>}
              {error instanceof ApiError && error.requestId && (
                <p className="text-xs break-all text-muted-foreground">
                  İstek kimliği: {error.requestId}
                </p>
              )}
            </div>
          )}
          {!linkInvalid && (
            <Button
              className="w-full"
              disabled={mutation.isPending}
              onClick={() => confirm(token)}
            >
              {mutation.isPending && (
                <Loader2 aria-hidden="true" className="animate-spin" />
              )}
              {actionLabel}
            </Button>
          )}
        </>
      )}
    </div>
  )
}
