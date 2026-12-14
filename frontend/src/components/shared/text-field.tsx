import type { ComponentProps, ReactNode } from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** Etiket, giriş, açıklama ve alan hatası; hata ekran okuyucuya bağlanır. */
export function TextField({
  id,
  label,
  error,
  hint,
  ...props
}: ComponentProps<typeof Input> & {
  id: string
  label: string
  error?: string
  hint?: ReactNode
}) {
  const described = error ? `${id}-error` : hint ? `${id}-hint` : undefined
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        aria-invalid={!!error}
        aria-describedby={described}
        {...props}
      />
      {error ? (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-sm text-muted-foreground">
            {hint}
          </p>
        )
      )}
    </div>
  )
}
