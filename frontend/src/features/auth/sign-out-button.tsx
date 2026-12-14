import { LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { forgetReturnTo } from './return-to'
import { sessionStore } from './session-store'
import type { SessionType } from './types'

/**
 * Backend'de logout endpoint'i yoktur: token yalnızca bu tarayıcıdan silinir,
 * süresi dolana kadar sunucuda geçerli kalır.
 */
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
  const signOut = () => {
    forgetReturnTo(type)
    sessionStore.signOut(type)
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      className={cn('text-muted-foreground', className)}
      onClick={signOut}
    >
      <LogOut aria-hidden="true" />
      <span className={cn(compact && 'max-sm:sr-only')}>{label}</span>
    </Button>
  )
}
