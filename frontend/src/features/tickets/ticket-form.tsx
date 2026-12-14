import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useController, useForm } from 'react-hook-form'

import { ErrorState } from '@/components/shared/error-state'
import { FormError } from '@/components/shared/form-error'
import { LoadingState } from '@/components/shared/loading-state'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { publicCategoriesQuery } from '@/features/company/queries'
import { ApiError } from '@/lib/api/api-error'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

import { AttachmentPicker } from './attachment-picker'
import { attachmentError } from './attachments'
import type { CreatedTicket, NewTicket } from './types'

/** Sınırlar backend CreateTicketDto ile aynıdır. */
const schema = z.object({
  categoryId: z.string().min(1, 'Kategori seçin.'),
  subject: z
    .string()
    .trim()
    .min(1, 'Konu boş bırakılamaz.')
    .max(200, 'Konu en fazla 200 karakter olabilir.'),
  message: z
    .string()
    .trim()
    .min(1, 'Mesaj boş bırakılamaz.')
    .max(10_000, 'Mesaj en fazla 10.000 karakter olabilir.'),
  files: z.array(z.instanceof(File)).superRefine((files, context) => {
    const message = attachmentError(files)
    if (message) context.addIssue({ code: 'custom', message })
  }),
})

type Values = z.infer<typeof schema>

const describedBy = (id: string, error: unknown) => ({
  id,
  'aria-invalid': !!error,
  'aria-describedby': error ? `${id}-error` : undefined,
})

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null
  return (
    <p id={`${id}-error`} className="text-sm text-destructive">
      {message}
    </p>
  )
}

interface TicketFormProps {
  companyId: string
  create: (ticket: NewTicket, files: File[]) => Promise<CreatedTicket>
  success: (ticket: CreatedTicket) => ReactNode
  /** Hata koduna göre ek açıklama veya bağlantı. */
  errorHelp?: (error: ApiError) => ReactNode
}

export function TicketForm({
  companyId,
  create,
  success,
  errorHelp,
}: TicketFormProps) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const categories = useQuery(publicCategoriesQuery(companyId))
  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { categoryId: '', subject: '', message: '', files: [] },
  })
  const {
    field: { value: categoryId, onChange: selectCategory, ref: categoryRef },
  } = useController({ control, name: 'categoryId' })
  const {
    field: { value: files },
  } = useController({ control, name: 'files' })

  const mutation = useMutation({
    mutationFn: ({ files, ...ticket }: Values) => create(ticket, files),
    onError: (error) => {
      if (!(error instanceof ApiError)) return
      for (const { field, message } of error.details) {
        if (
          field === 'categoryId' ||
          field === 'subject' ||
          field === 'message'
        ) {
          setError(field, { message })
        }
      }
      // Seçilen kategori artık kullanılamıyorsa liste yenilenir.
      if (
        error.code === 'CATEGORY_INACTIVE' ||
        error.code === 'RESOURCE_NOT_FOUND'
      ) {
        setValue('categoryId', '')
        void categories.refetch()
      }
    },
  })
  // Talep oluşturma tekrarlanabilir bir işlem değildir.
  const send = useSingleFlight((values: Values) =>
    mutation.mutateAsync(values).catch(() => {}),
  )

  if (mutation.isSuccess) return success(mutation.data)
  if (categories.isPending) return <LoadingState />
  if (categories.isError) {
    return (
      <ErrorState
        message="Kategoriler alınamadı."
        onRetry={() => void categories.refetch()}
      />
    )
  }
  if (!categories.data.length) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Bu şirkette şu anda talep açılabilecek bir kategori yok.
      </p>
    )
  }

  const error = mutation.error
  const apiError = error instanceof ApiError ? error : null
  // Yanıt alınamadıysa talep yine de oluşmuş olabilir.
  const outcomeUnknown =
    apiError?.code === 'NETWORK_ERROR' || (apiError?.status ?? 0) >= 500
  const linkInvalid = apiError?.code === 'VERIFICATION_LINK_INVALID'

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => void handleSubmit(send)(event)}
    >
      <div className="space-y-2">
        <Label htmlFor="category">Kategori</Label>
        <Select value={categoryId} onValueChange={selectCategory}>
          <SelectTrigger
            {...describedBy('category', errors.categoryId)}
            ref={categoryRef}
            className="w-full"
          >
            <SelectValue placeholder="Seçiniz" />
          </SelectTrigger>
          <SelectContent>
            {categories.data.map(({ id, name }) => (
              <SelectItem key={id} value={id}>
                {name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldError id="category" message={errors.categoryId?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="subject">Konu</Label>
        <Input
          {...describedBy('subject', errors.subject)}
          maxLength={200}
          {...register('subject')}
        />
        <FieldError id="subject" message={errors.subject?.message} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="message">Mesaj</Label>
        <Textarea
          {...describedBy('message', errors.message)}
          rows={6}
          maxLength={10_000}
          {...register('message')}
        />
        <FieldError id="message" message={errors.message?.message} />
      </div>

      <AttachmentPicker
        files={files}
        error={errors.files?.message}
        hint="PNG, JPEG, PDF veya TXT. En fazla 3 dosya; dosya başına 10 MB, toplam 20 MiB."
        onChange={(next) => setValue('files', next, { shouldValidate: true })}
      />

      <FormError error={error}>
        {outcomeUnknown && (
          <p>
            Talebiniz oluşturulmuş olabilir. Tekrar göndermeden önce e-postanızı
            kontrol edin.
          </p>
        )}
        {apiError && errorHelp?.(apiError)}
      </FormError>

      {!linkInvalid && (
        <Button type="submit" className="w-full" disabled={mutation.isPending}>
          {mutation.isPending && (
            <Loader2 aria-hidden="true" className="animate-spin" />
          )}
          Talep oluştur
        </Button>
      )}
    </form>
  )
}
