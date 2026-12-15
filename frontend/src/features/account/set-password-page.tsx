import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'

import { FormError } from '@/components/shared/form-error'
import { PageHeader } from '@/components/shared/page-header'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { resetAccountPassword, setUpAccount } from '@/features/auth/api'
import {
  consumeReturnTo,
  forgetReturnTo,
  rememberReturnTo,
  ticketLinkPath,
} from '@/features/auth/return-to'
import { sessionStore } from '@/features/auth/session-store'
import { useFragmentParams } from '@/features/auth/use-fragment-params'
import { ApiError } from '@/lib/api/api-error'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

const PAGES = {
  setup: {
    title: 'Parola belirleyin',
    submit: 'Hesabı oluştur',
    again: { to: '/account/register', label: 'Yeni bağlantı isteyin' },
  },
  reset: {
    title: 'Parolayı yenileyin',
    submit: 'Parolayı değiştir',
    again: { to: '/account/forgot-password', label: 'Yeni bağlantı isteyin' },
  },
}

// Sınırlar backend/API_REFERENCE.md'den.
const schema = z
  .object({
    password: z
      .string()
      .min(10, 'Parola en az 10 karakter olmalıdır.')
      .max(128, 'Parola en fazla 128 karakter olabilir.'),
    confirm: z.string(),
  })
  .refine((value) => value.password === value.confirm, {
    path: ['confirm'],
    message: 'Parolalar aynı değil.',
  })

const linkClass = 'text-primary underline underline-offset-4'

type Kind = keyof typeof PAGES

/** E-postadaki tek kullanımlık bağlantıyla parola belirlenir. */
export function SetPasswordPage({ kind }: { kind: Kind }) {
  const token = useFragmentParams().get('token')
  // Aynı sekmede açılan yeni bağlantı eski sonucu ve girdileri taşımaz.
  return <SetPasswordForm key={token} kind={kind} token={token} />
}

function SetPasswordForm({
  kind,
  token,
}: {
  kind: Kind
  token: string | null
}) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const { title, submit, again } = PAGES[kind]
  const navigate = useNavigate()
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirm: '' },
  })
  const mutation = useMutation({
    mutationFn: async (password: string) => {
      if (kind === 'reset') {
        const reset = await resetAccountPassword(token!, password)
        // Girişten sonra bağlantının istendiği talebe dönülür.
        if (reset) rememberReturnTo('account', ticketLinkPath(reset.target))
        return
      }
      const { accessToken, target } = await setUpAccount(token!, password)
      sessionStore.set('account', accessToken)
      // E-postadaki hedef bu cihazdaki kayıttan önce gelir.
      const next = target ? ticketLinkPath(target) : consumeReturnTo('account')
      if (target) forgetReturnTo('account')
      await navigate(next, { replace: true })
    },
  })
  const send = useSingleFlight(({ password }: { password: string }) =>
    // Hata mutation.error üzerinden gösterilir.
    mutation.mutateAsync(password).catch(() => {}),
  )
  const linkInvalid =
    mutation.error instanceof ApiError &&
    mutation.error.code === 'VERIFICATION_LINK_INVALID'

  return (
    <div className="space-y-6">
      <PageHeader title={title} />
      {!token ? (
        <p role="alert" className="text-sm text-muted-foreground">
          Bağlantı eksik veya hatalı. E-postanızdaki bağlantıyı yeniden açın.
        </p>
      ) : kind === 'reset' && mutation.isSuccess ? (
        <p role="status" className="text-sm">
          Parolanız değiştirildi ve tüm oturumlarınız kapatıldı.{' '}
          <Link to="/login" className={linkClass}>
            Giriş yapın
          </Link>
        </p>
      ) : (
        <form
          noValidate
          className="space-y-4"
          onSubmit={(event) => void handleSubmit(send)(event)}
        >
          <TextField
            id="password"
            label="Yeni parola"
            type="password"
            autoComplete="new-password"
            hint="En az 10 karakter."
            error={errors.password?.message}
            {...register('password')}
          />
          <TextField
            id="confirm"
            label="Parola (tekrar)"
            type="password"
            autoComplete="new-password"
            error={errors.confirm?.message}
            {...register('confirm')}
          />
          <FormError error={mutation.error}>
            {linkInvalid && (
              <p>
                <Link to={again.to} className="underline underline-offset-4">
                  {again.label}
                </Link>
              </p>
            )}
          </FormError>
          <SubmitButton className="w-full" pending={mutation.isPending}>
            {submit}
          </SubmitButton>
        </form>
      )}
    </div>
  )
}
