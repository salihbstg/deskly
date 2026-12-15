import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'

import { FormError } from '@/components/shared/form-error'
import { PageHeader } from '@/components/shared/page-header'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { requestAccountLink } from '@/features/auth/api'
import { pendingTicket } from '@/features/auth/return-to'
import { emailSchema } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

const PAGES = {
  setup: {
    title: 'Hesap oluştur',
    description:
      'E-posta adresinizi doğrulamak ve parola belirlemek için bağlantı gönderilir.',
    submit: 'Bağlantı gönder',
  },
  reset: {
    title: 'Parolamı unuttum',
    description: 'Parolanızı yenilemek için e-posta adresinizi girin.',
    submit: 'Sıfırlama bağlantısı gönder',
  },
}

const schema = z.object({ email: emailSchema })

/** Hesap kurulumu veya parola sıfırlama bağlantısı ister. */
export function AccountLinkPage({ kind }: { kind: 'setup' | 'reset' }) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const { title, description, submit } = PAGES[kind]
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { email: '' },
  })
  const mutation = useMutation({
    mutationFn: (email: string) =>
      requestAccountLink(kind, email, pendingTicket()),
  })
  const send = useSingleFlight(({ email }: { email: string }) =>
    // Hata mutation.error üzerinden gösterilir.
    mutation.mutateAsync(email).catch(() => {}),
  )

  return (
    <div className="space-y-6">
      <PageHeader title={title} />
      {mutation.isSuccess ? (
        <div className="space-y-4 text-sm">
          <div role="status" className="space-y-2">
            <p className="font-medium">{mutation.data.message}</p>
            <p className="text-muted-foreground">
              Bağlantı 30 dakika geçerlidir ve bir kez kullanılabilir.
            </p>
          </div>
          <Button
            variant="outline"
            className="w-full"
            onClick={() => mutation.reset()}
          >
            Farklı bir adres dene
          </Button>
        </div>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={(event) => void handleSubmit(send)(event)}
        >
          <p className="text-sm text-muted-foreground">{description}</p>
          <TextField
            id="email"
            label="E-posta"
            type="email"
            autoComplete="email"
            error={errors.email?.message}
            {...register('email')}
          />
          <FormError error={mutation.error} />
          <SubmitButton className="w-full" pending={mutation.isPending}>
            {submit}
          </SubmitButton>
        </form>
      )}
      <p className="text-center text-sm">
        <Link
          to="/login"
          className="text-primary underline underline-offset-4"
        >
          Hesap girişine dön
        </Link>
      </p>
    </div>
  )
}
