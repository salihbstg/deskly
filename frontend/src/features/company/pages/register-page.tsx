import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'

import { ErrorState } from '@/components/shared/error-state'
import { FormError } from '@/components/shared/form-error'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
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
        <Link to="/account/login" onClick={remember}>
          Hesabım var, giriş yap
        </Link>
      </Button>
      <p className="text-center text-sm">
        <Link to="/login" className="text-primary underline underline-offset-4">
          Şirketiniz zaten kayıtlı mı? Giriş yapın
        </Link>
      </p>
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
              Şirket oluşturulmuş olabilir. Yeniden denemeden önce e-postanızla
              giriş bağlantısı istemeyi deneyin.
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

/** Kayıt personel oturumu açmaz: giriş bağlantısı ayrıca istenir. */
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
