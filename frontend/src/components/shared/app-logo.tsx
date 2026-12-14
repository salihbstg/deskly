import { LifeBuoy } from 'lucide-react'

import { APP_NAME } from '@/lib/constants'
import { cn } from '@/lib/utils'

export function AppLogo({ className }: { className?: string }) {
  return (
    <span
      className={cn('inline-flex items-center gap-2 font-semibold', className)}
    >
      <LifeBuoy aria-hidden="true" className="size-5 text-primary" />
      {APP_NAME}
    </span>
  )
}
