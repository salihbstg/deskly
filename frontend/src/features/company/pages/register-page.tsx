import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'

import { ErrorState } from '@/components/shared/error-state'
import { FormError } from '@/components/shared/form-error'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { enterContext } from '@/features/auth/api'
import { rememberReturnTo } from '@/features/auth/return-to'
import { sessionStore } from '@/features/auth/session-store'
import { SignOutButton } from '@/features/auth/sign-out-button'
import { useSession } from '@/features/auth/use-session'
import { ApiError } from '@/lib/api/api-error'
import { applyFieldErrors, requiredText } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

import { createCompany } from '../api'
import { PortalAddress } from '../portal-address'
import type { CreatedCompany } from '../types'

const schema = z.object({
  name: requiredText('Şirket adı', 100),
  fullName: requiredText('Kurucu adı', 150),
})
type Values = z.infer<typeof schema>

/** Şirket yalnızca doğrulanmış bir hesapla açılır. */
export function RegisterPage() {
  const session = useSession('account')

  switch (session.status) {
    case 'loading':
      return <LoadingState label="Oturum doğrulanıyor…" />
    case 'error':
      return (
        <ErrorState message={session.error.message} onRetry={session.retry} />
      )
    case 'anonymous':
      return <AccountRequired />
    case 'authenticated':
      return <CompanyForm email={session.principal.email} />
  }
}

function AccountRequired() {
  // Hesap kurulumu veya girişten sonra bu sayfaya dönülür.
  const remember = () => rememberReturnTo('account', '/register')

  return (
    <div className="space-y-4">
      <PageHeader
        title="Şirket oluştur"
        description="Şirket açmadan önce e-posta adresinizi doğrulayan bir hesap gerekir."
      />
      <Button asChild className="w-full">
        <Link to="/account/register" onClick={remember}>
          Hesap oluştur
        </Link>
      </Button>
      <Button asChild variant="outline" className="w-full">
        <Link to="/login" onClick={remember}>
          Hesabım var, giriş yap
        </Link>
      </Button>
    </div>
  )
}

function CompanyForm({ email }: { email: string }) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: '', fullName: '' },
  })
  const mutation = useMutation({
    mutationFn: ({ name, fullName }: Values) =>
      createCompany({ name, founder: { fullName } }),
    onSuccess: (company) =>
      sessionStore.rememberCompany('staff', company.id),
    onError: (error) =>
      applyFieldErrors<keyof Values>(
        error,
        { name: 'name', 'founder.fullName': 'fullName' },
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
        description="Bu hesap şirketin kurucusu olur."
      />
      <p className="text-sm">
        Kurucu e-postası:{' '}
        <span className="font-medium break-all">{email}</span>
      </p>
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
        <FormError error={error}>
          {outcomeUnknown && (
            <p>
              Şirket oluşturulmuş olabilir. Yeniden denemeden önce Şirketlerim
              ekranını kontrol edin.
            </p>
          )}
        </FormError>
        <SubmitButton pending={mutation.isPending} className="w-full">
          Şirket oluştur
        </SubmitButton>
      </form>
      <SignOutButton type="account" label="Farklı bir hesap kullan" />
    </div>
  )
}

function Registered({ company }: { company: CreatedCompany }) {
  const navigate = useNavigate()
  const open = useMutation({
    mutationFn: async () => {
      await enterContext('staff', company.id)
      await navigate('/app')
    },
  })

  return (
    <div className="space-y-4">
      <PageHeader title="Şirketiniz oluşturuldu" description={company.name} />
      <PortalAddress companyId={company.id} />
      <p className="text-sm text-muted-foreground">
        Müşterileriniz bu adresi kullanır. Müşteri erişimi "kısıtlı" modda
        başlar; Şirket Ayarları'ndan değiştirebilirsiniz.
      </p>
      <FormError error={open.error} />
      <SubmitButton
        type="button"
        className="w-full"
        pending={open.isPending}
        onClick={() => open.mutate()}
      >
        Panele git
      </SubmitButton>
    </div>
  )
}
