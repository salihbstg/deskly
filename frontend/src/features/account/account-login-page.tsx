import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { FormError } from '@/components/shared/form-error'
import { PageHeader } from '@/components/shared/page-header'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { accountSignIn } from '@/features/auth/api'
import { consumeReturnTo } from '@/features/auth/return-to'
import { sessionStore } from '@/features/auth/session-store'
import {
  COMPANY_SESSION_TYPES,
  type CompanySessionType,
} from '@/features/auth/types'
import { emailSchema } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

const schema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Parolanızı girin.').max(128),
})
type Credentials = z.infer<typeof schema>

const linkClass = 'text-primary underline underline-offset-4'

const OPEN: Record<CompanySessionType, { to: string; label: string }> = {
  staff: { to: '/app', label: 'Personel paneline git' },
  customer: { to: '/portal', label: 'Destek taleplerime git' },
  guest: { to: '/guest/ticket', label: 'Misafir talebime git' },
}
const LINK_PAGES: Record<string, string> = {
  staff: 'staff-login',
  customer: 'login',
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Merkezi giriş: şirket adresi istenmez, şirket girişten sonra seçilir. */
export function AccountLoginPage() {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const company = params.get('company') ?? ''
  const linkPage = LINK_PAGES[params.get('as') ?? '']
  const sessions = COMPANY_SESSION_TYPES.filter((type) =>
    sessionStore.hint(type),
  )
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })
  const mutation = useMutation({
    mutationFn: async ({ email, password }: Credentials) => {
      const { accessToken } = await accountSignIn(email, password)
      sessionStore.set('account', accessToken)
      await navigate(consumeReturnTo('account'), { replace: true })
    },
  })
  const send = useSingleFlight((values: Credentials) =>
    // Hata mutation.error üzerinden gösterilir.
    mutation.mutateAsync(values).catch(() => {}),
  )

  return (
    <div className="space-y-6">
      <PageHeader title="Giriş yap" />
      {sessions.length > 0 && (
        <section aria-label="Açık oturumlar" className="space-y-2">
          {sessions.map((type) => (
            <Button key={type} asChild className="w-full">
              <Link to={OPEN[type].to}>{OPEN[type].label}</Link>
            </Button>
          ))}
        </section>
      )}
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => void handleSubmit(send)(event)}
      >
        <TextField
          id="email"
          label="E-posta"
          type="email"
          autoComplete="username"
          error={errors.email?.message}
          {...register('email')}
        />
        <TextField
          id="password"
          label="Parola"
          type="password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />
        <FormError error={mutation.error} />
        <SubmitButton className="w-full" pending={mutation.isPending}>
          Giriş yap
        </SubmitButton>
      </form>
      <p className="flex flex-wrap justify-between gap-2 text-sm">
        <Link to="/account/forgot-password" className={linkClass}>
          Parolamı unuttum
        </Link>
        <Link to="/account/register" className={linkClass}>
          Hesap oluştur
        </Link>
      </p>
      {linkPage && UUID.test(company) && (
        <p className="text-center text-sm">
          <Link to={`/c/${company}/${linkPage}/link`} className={linkClass}>
            Parolasız, e-posta bağlantısıyla giriş yap
          </Link>
        </p>
      )}
      <p className="text-center text-sm text-muted-foreground">
        Şirketiniz henüz Deskly kullanmıyor mu?{' '}
        <Link to="/register" className={linkClass}>
          Şirket oluşturun
        </Link>
      </p>
    </div>
  )
}
