import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Loader2, Send } from 'lucide-react'
import type { ChangeEvent, ReactNode } from 'react'
import { useController, useForm } from 'react-hook-form'

import { FormError } from '@/components/shared/form-error'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@/lib/api/api-error'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

import { AttachmentPicker } from './attachment-picker'
import { attachmentError, MAX_FILES, MAX_TOTAL_BYTES } from './attachments'
import { formatBytes } from './format'
import type { Attachment } from './types'

/** Ek sınırı ticket başınadır: önceki ekler de sayılır. */
function makeSchema(existing: Attachment[]) {
  const usedBytes = existing.reduce((sum, file) => sum + file.sizeBytes, 0)
  return z.object({
    content: z
      .string()
      .trim()
      .min(1, 'Mesaj boş bırakılamaz.')
      .max(10_000, 'Mesaj en fazla 10.000 karakter olabilir.'),
    files: z.array(z.instanceof(File)).superRefine((files, context) => {
      if (!files.length) return
      let message = attachmentError(files)
      const total = files.reduce((sum, file) => sum + file.size, usedBytes)
      if (!message && files.length + existing.length > MAX_FILES) {
        message = `Bu talebe en fazla ${MAX_FILES - existing.length} dosya daha eklenebilir.`
      } else if (!message && total > MAX_TOTAL_BYTES) {
        message = 'Talebin toplam ek sınırı (20 MiB) aşılıyor.'
      }
      if (message) context.addIssue({ code: 'custom', message })
    }),
  })
}

type Values = { content: string; files: File[] }

interface MessageFormProps {
  attachments: Attachment[]
  submit: (content: string, files: File[]) => Promise<unknown>
  /** Gönderimden sonra ticket verilerini yeniler. */
  refresh: () => Promise<unknown>
  /** Yazılan metin değiştikçe (ve gönderilince boş olarak) çağrılır. */
  onDraftChange?: (text: string) => void
  /** Doluysa talep mesaj almaz; yazılmış taslak yine de gösterilir. */
  closed?: ReactNode
}

export function MessageForm({
  attachments,
  submit,
  refresh,
  onDraftChange,
  closed,
}: MessageFormProps) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const {
    register,
    control,
    handleSubmit,
    setValue,
    reset,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(makeSchema(attachments)),
    defaultValues: { content: '', files: [] },
  })
  const {
    field: { value: files },
  } = useController({ control, name: 'files' })
  const {
    field: { value: draft },
  } = useController({ control, name: 'content' })

  const mutation = useMutation({
    mutationFn: ({ content, files }: Values) =>
      submit(content, files),
    onSuccess: () => {
      reset()
      onDraftChange?.('')
      return refresh()
    },
    // Ticket kapanmış olabilir veya mesaj yine de kaydedilmiş olabilir.
    onError: () => void refresh(),
  })
  const send = useSingleFlight((values: Values) =>
    mutation.mutateAsync(values).then(
      () => {},
      () => {},
    ),
  )

  const apiError = mutation.error instanceof ApiError ? mutation.error : null
  const outcomeUnknown =
    apiError?.code === 'NETWORK_ERROR' || (apiError?.status ?? 0) >= 500
  const remaining = Math.max(0, MAX_FILES - attachments.length)
  const used = attachments.reduce((sum, file) => sum + file.sizeBytes, 0)

  if (closed) {
    return (
      <div className="space-y-3">
        {closed}
        <FormError error={mutation.error} />
        {draft && (
          <Textarea
            aria-label="Gönderilemeyen mesajınız"
            readOnly
            rows={5}
            value={draft}
          />
        )}
      </div>
    )
  }

  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={(event) => void handleSubmit(send)(event)}
    >
      <div className="space-y-2">
        <Label htmlFor="reply">Yanıtınız</Label>
        <Textarea
          id="reply"
          rows={5}
          maxLength={10_000}
          aria-invalid={!!errors.content}
          aria-describedby={errors.content ? 'reply-error' : undefined}
          {...register('content', {
            onChange: (event: ChangeEvent<HTMLTextAreaElement>) =>
              onDraftChange?.(event.target.value),
          })}
        />
        {errors.content && (
          <p id="reply-error" className="text-sm text-destructive">
            {errors.content.message}
          </p>
        )}
      </div>

      {remaining > 0 ? (
        <AttachmentPicker
          files={files}
          error={errors.files?.message}
          hint={`PNG, JPEG, PDF veya TXT. Bu talepte ${remaining} dosya hakkı kaldı; kullanılan boyut ${attachments.length ? formatBytes(used) : '0 KB'} / 20 MiB.`}
          onChange={(next) =>
            setValue('files', next, { shouldValidate: true })
          }
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          Bu talep en fazla dosya sayısına ({MAX_FILES}) ulaştı.
        </p>
      )}

      <FormError error={mutation.error}>
        {outcomeUnknown && (
          <p>
            Mesaj gönderilmiş olabilir. Tekrar göndermeden önce mesaj geçmişini
            kontrol edin.
          </p>
        )}
      </FormError>
      {mutation.isSuccess && (
        <p role="status" className="text-sm text-success">
          Mesaj gönderildi.
        </p>
      )}

      <Button type="submit" disabled={mutation.isPending}>
        {mutation.isPending ? (
          <Loader2 aria-hidden="true" className="animate-spin" />
        ) : (
          <Send aria-hidden="true" />
        )}
        Gönder
      </Button>
    </form>
  )
}
