import { ArrowLeftRight } from 'lucide-react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { sessionStore } from './session-store'

/** Yalnızca hesap oturumu varken: başka şirkete veya üyeliğe geçiş. */
export function SwitchCompanyLink({
  compact = false,
  className,
}: {
  compact?: boolean
  className?: string
}) {
  if (!sessionStore.hint('account')) return null

  return (
    <Button
      asChild
      variant="ghost"
      size="sm"
      className={cn('text-muted-foreground', className)}
    >
      <Link to="/select?choose=1">
        <ArrowLeftRight aria-hidden="true" />
        <span className={cn(compact && 'max-sm:sr-only')}>Şirket değiştir</span>
      </Link>
    </Button>
  )
}
