import { ApiError } from '@/lib/api/api-error'
import * as z from '@/lib/zod'

/** Backend alan hatalarını ilgili form alanlarına yazar. */
export function applyFieldErrors<Field extends string>(
  error: Error,
  fields: Record<string, Field>,
  setError: (field: Field, error: { message: string }) => void,
) {
  if (!(error instanceof ApiError)) return
  for (const { field, message } of error.details) {
    if (Object.hasOwn(fields, field)) setError(fields[field], { message })
  }
}

// Ayrıntılı doğrulama backend'dedir.
export const emailSchema = z
  .string()
  .trim()
  .max(254, 'E-posta adresi en fazla 254 karakter olabilir.')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Geçerli bir e-posta adresi giriniz.')

export const requiredText = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} boş bırakılamaz.`)
    .max(max, `${label} en fazla ${max} karakter olabilir.`)
