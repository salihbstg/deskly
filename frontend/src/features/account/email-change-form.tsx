import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'

import { FormError } from '@/components/shared/form-error'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { requestAccountEmailChange } from '@/features/auth/api'
import { emailSchema } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

const schema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Parolanızı girin.').max(128),
})
type Values = z.infer<typeof schema>

export function EmailChangeForm() {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })
  const mutation = useMutation({
    mutationFn: ({ email, password }: Values) =>
      requestAccountEmailChange(email, password),
  })
  const send = useSingleFlight((values: Values) =>
    // Hata mutation.error üzerinden gösterilir.
    mutation.mutateAsync(values).catch(() => {}),
  )

  return (
    <section aria-labelledby="email-title" className="space-y-3">
      <h2 id="email-title" className="font-semibold">
        E-posta adresini değiştir
      </h2>
      <p className="text-sm text-muted-foreground">
        Bağlı tüm şirket üyeliklerinizde adres değişir ve oturumlarınız kapanır.
      </p>
      <form
        noValidate
        className="space-y-3"
        onSubmit={(event) => void handleSubmit(send)(event)}
      >
        <TextField
          id="new-email"
          label="Yeni e-posta"
          type="email"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          id="current-password"
          label="Mevcut parola"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <FormError error={mutation.error} />
        {mutation.isSuccess && (
          <p role="status" className="text-sm">
            {mutation.data.message}
          </p>
        )}
        <SubmitButton pending={mutation.isPending}>
          Doğrulama bağlantısı gönder
        </SubmitButton>
      </form>
    </section>
  )
}
