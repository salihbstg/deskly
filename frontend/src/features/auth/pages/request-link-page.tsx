import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useParams } from 'react-router'

import { FormError } from '@/components/shared/form-error'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { CompanyPage } from '@/features/company/company-page'
import { ApiError } from '@/lib/api/api-error'
import { emailSchema } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

import { requestLink, type LinkKind } from '../api'

/** Geçerlilik süreleri backend/API_REFERENCE.md'den. */
const PAGES: Record<
  LinkKind,
  {
    title: string
    description: string
    submit: string
    validity: string
    other?: { path: string; label: string }
  }
> = {
  staff: {
    title: 'Personel girişi',
    description:
      'E-posta adresinize tek kullanımlık giriş bağlantısı gönderilir.',
    submit: 'Giriş bağlantısı gönder',
    validity: '15 dakika',
  },
  customer: {
    title: 'Müşteri girişi',
    description:
      'E-posta adresinize tek kullanımlık giriş bağlantısı gönderilir.',
    submit: 'Giriş bağlantısı gönder',
    validity: '15 dakika',
    other: {
      path: 'access',
      label: 'Misafir olarak talep açtıysanız erişim bağlantısı isteyin',
    },
  },
  access: {
    title: 'Erişim bağlantısı',
    description: 'Açık destek talebinizi görüntülemek için bağlantı isteyin.',
    submit: 'Erişim bağlantısı gönder',
    validity: '7 gün',
    other: { path: 'login', label: 'Müşteri hesabınız varsa giriş yapın' },
  },
  verify: {
    title: 'Adres doğrulama',
    description: 'Talep açabilmek için önce e-posta adresinizi doğrulayın.',
    submit: 'Doğrulama bağlantısı gönder',
    validity: '30 dakika',
    other: { path: 'access', label: 'Zaten açık bir talebiniz mi var?' },
  },
}

const schema = z.object({ email: emailSchema })

export function RequestLinkPage({ kind }: { kind: LinkKind }) {
  const { companyId = '' } = useParams()
  const { title, other } = PAGES[kind]
  const base = `/c/${encodeURIComponent(companyId)}`

  return (
    <CompanyPage companyId={companyId} title={title}>
      {(company) =>
        // Backend bu modlarda doğrulama e-postasını sessizce göndermez.
        kind === 'verify' && company && company.customerAccessMode !== 'OPEN' ? (
          <div className="space-y-4 text-sm">
            <p role="status">
              {company.customerAccessMode === 'RESTRICTED'
                ? 'Bu şirkette talep açmak için müşteri girişi gerekir.'
                : 'Bu şirkette talep açma henüz desteklenmiyor.'}
            </p>
            <Button asChild className="w-full">
              <Link to={`${base}/login`}>Müşteri girişi</Link>
            </Button>
          </div>
        ) : (
          <>
            {/* Adres veya tür değişince form ve sonuç sıfırlanır. */}
            <RequestLinkForm
              key={`${kind}:${companyId}`}
              kind={kind}
              companyId={companyId}
            />
            {other && (
              <p className="text-center text-sm">
                <Link
                  to={`${base}/${other.path}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {other.label}
                </Link>
              </p>
            )}
          </>
        )
      }
    </CompanyPage>
  )
}

function RequestLinkForm({
  kind,
  companyId,
}: {
  kind: LinkKind
  companyId: string
}) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const { description, submit, validity } = PAGES[kind]
  // Kayıt sonrası kurucunun adresi yeniden yazdırılmaz.
  const state = useLocation().state as { email?: unknown } | null
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      email: typeof state?.email === 'string' ? state.email : '',
    },
  })
  const mutation = useMutation({
    mutationFn: (email: string) => requestLink(kind, companyId, email),
    onError: (error) => {
      const detail =
        error instanceof ApiError &&
        error.details.find((item) => item.field === 'email')
      if (detail) setError('email', { message: detail.message })
    },
  })
  const send = useSingleFlight(({ email }: { email: string }) =>
    // Hata mutation.error üzerinden gösterilir.
    mutation.mutateAsync(email).catch(() => {}),
  )

  if (mutation.isSuccess) {
    return (
      <div className="space-y-4 text-sm">
        <div role="status" className="space-y-2">
          <p className="font-medium">{mutation.data.message}</p>
          <p className="text-muted-foreground">
            Bağlantı {validity} geçerlidir ve bir kez kullanılabilir.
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
    )
  }

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => void handleSubmit(send)(event)}
    >
      <p className="text-sm text-muted-foreground">{description}</p>
      <div className="space-y-2">
        <Label htmlFor="email">E-posta</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          aria-invalid={!!errors.email}
          aria-describedby={errors.email ? 'email-error' : undefined}
          {...register('email')}
        />
        {errors.email && (
          <p id="email-error" className="text-sm text-destructive">
            {errors.email.message}
          </p>
        )}
      </div>
      <FormError error={mutation.error} />
      <Button type="submit" className="w-full" disabled={mutation.isPending}>
        {mutation.isPending && (
          <Loader2 aria-hidden="true" className="animate-spin" />
        )}
        {submit}
      </Button>
    </form>
  )
}
