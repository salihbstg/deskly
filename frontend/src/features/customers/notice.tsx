import { FormError } from '@/components/shared/form-error'

/** Son işlemin sonucu. */
export type NoticeValue = { ok: string } | { error: Error } | undefined

export function Notice({ value }: { value: NoticeValue }) {
  if (!value) return null
  if ('error' in value) return <FormError error={value.error} />
  return (
    <p
      role="status"
      className="rounded-md border border-success/25 bg-success/10 p-3 text-sm text-success"
    >
      {value.ok}
    </p>
  )
}
