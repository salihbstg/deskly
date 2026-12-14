import { LoaderCircle } from 'lucide-react'
import type { ComponentProps } from 'react'

import { Button } from '@/components/ui/button'

/** İstek sürerken kilitlenir. */
export function SubmitButton({
  pending,
  children,
  ...props
}: ComponentProps<typeof Button> & { pending: boolean }) {
  return (
    <Button type="submit" disabled={pending} {...props}>
      {pending && <LoaderCircle aria-hidden="true" className="animate-spin" />}
      {children}
    </Button>
  )
}
