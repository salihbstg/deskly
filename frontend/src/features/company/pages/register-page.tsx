import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'

import { FormError } from '@/components/shared/form-error'
import { PageHeader } from '@/components/shared/page-header'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { sessionStore } from '@/features/auth/session-store'
import { ApiError } from '@/lib/api/api-error'
import { applyFieldErrors, emailSchema, requiredText } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

import { createCompany } from '../api'
import { PortalAddress } from '../portal-address'
import type { CreatedCompany } from '../types'

const schema = z.object({
  name: requiredText('Şirket adı', 100),
  fullName: requiredText('Kurucu adı', 150),
  email: emailSchema,
})
type Values = z.infer<typeof schema>

export function RegisterPage() {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', fullName: '', email: '' },
  })
  const mutation = useMutation({
    mutationFn: ({ name, fullName, email }: Values) =>
      createCompany({ name, founder: { fullName, email } }),
    onSuccess: (company) =>
      sessionStore.rememberCompany('staff', company.id),
    onError: (error) =>
      applyFieldErrors<keyof Values>(
        error,
        {
          name: 'name',
          'founder.fullName': 'fullName',
          'founder.email': 'email',
        },
        setError,
      ),
  })
  // Kayıt tekrarlanabilir bir işlem değildir.
  const send = useSingleFlight((values: Values) =>
    mutation.mutateAsync(values).catch(() => {}),
  )

  if (mutation.isSuccess) return <Registered company={mutation.data} />

  const error = mutation.error
  // Yanıt alınamadıysa şirket yine de oluşmuş olabilir.
  const outcomeUnknown =
    error instanceof ApiError &&
    (error.code === 'NETWORK_ERROR' || error.status >= 500)

  return (
    <div className="space-y-6">
      <PageHeader
        title="Şirket oluştur"
        description="Şirketiniz ve kurucu hesabı birlikte oluşturulur."
      />
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => void handleSubmit(send)(event)}
      >
        <TextField
          id="name"
          label="Şirket adı"
          autoComplete="organization"
          error={errors.name?.message}
          {...register('name')}
        />
        <TextField
          id="fullName"
          label="Kurucu adı soyadı"
          autoComplete="name"
          error={errors.fullName?.message}
          {...register('fullName')}
        />
        <TextField
          id="email"
          type="email"
          label="E-posta"
          autoComplete="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <FormError error={error}>
          {outcomeUnknown && (
            <p>
              Şirket oluşturulmuş olabilir. Yeniden denemeden önce e-postanızla
              giriş bağlantısı istemeyi deneyin.
            </p>
          )}
        </FormError>
        <SubmitButton pending={mutation.isPending} className="w-full">
          Şirket oluştur
        </SubmitButton>
      </form>
      <p className="text-center text-sm">
        <Link to="/login" className="text-primary underline underline-offset-4">
          Zaten hesabınız var mı? Giriş yapın
        </Link>
      </p>
    </div>
  )
}

/** Kayıt oturum açmaz ve e-posta göndermez: giriş bağlantısı ayrıca istenir. */
function Registered({ company }: { company: CreatedCompany }) {
  return (
    <div className="space-y-4">
      <PageHeader title="Şirketiniz oluşturuldu" description={company.name} />
      <p role="status" className="text-sm">
        Panele girmek için kurucu e-postanızla bir giriş bağlantısı isteyin.
      </p>
      <PortalAddress companyId={company.id} />
      <p className="text-sm text-muted-foreground">
        Bu adresi saklayın; giriş için gerekir. Müşteri erişimi "kısıtlı" modda
        başlar; Şirket Ayarları'ndan değiştirebilirsiniz.
      </p>
      <Button asChild className="w-full">
        <Link
          to={`/c/${company.id}/staff-login`}
          state={{ email: company.founder.email }}
        >
          Giriş bağlantısı iste
        </Link>
      </Button>
    </div>
  )
}
