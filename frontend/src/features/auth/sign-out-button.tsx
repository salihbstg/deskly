import { useMutation } from '@tanstack/react-query'
import { LogOut } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { forgetReturnTo } from './return-to'
import { logout } from './session-refresh'
import type { SessionType } from './types'

/** Oturumu sunucuda da kapatır. */
export function SignOutButton({
  type,
  compact = false,
  label = 'Çıkış yap',
  className,
}: {
  type: SessionType
  /** Dar ekranda yalnızca ikon (metin ekran okuyucuda kalır). */
  compact?: boolean
  label?: string
  className?: string
}) {
  // Yönlendirmeyi, oturumun kapandığını gören guard yapar.
  const signOut = useMutation({
    mutationFn: () => {
      forgetReturnTo(type)
      return logout(type)
    },
    networkMode: 'always',
  })

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className={cn('text-muted-foreground', className)}
        disabled={signOut.isPending}
        onClick={() => signOut.mutate()}
      >
        <LogOut aria-hidden="true" />
        <span className={cn(compact && 'max-sm:sr-only')}>{label}</span>
      </Button>
      {signOut.isError && (
        <p role="alert" className="text-xs text-destructive">
          Çıkış yapılamadı. Tekrar deneyin.
        </p>
      )}
    </>
  )
}
