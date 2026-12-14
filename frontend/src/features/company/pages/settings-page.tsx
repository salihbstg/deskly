import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'

import { FormError } from '@/components/shared/form-error'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { useStaffPrincipal } from '@/features/auth/principal'
import { sessionKey } from '@/features/auth/queries'
import { QueryError } from '@/features/tickets/query-error'
import { applyFieldErrors, requiredText } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

import { PortalAddress } from '../portal-address'
import { companyKeys } from '../queries'
import { companySettingsQuery, updateCompany } from '../settings-api'
import type { Company } from '../types'

// SITE_ACCOUNT MVP dışıdır: backend kabul etmez, sunulmaz.
const MODES = [
  {
    value: 'RESTRICTED',
    label: 'Kısıtlı (RESTRICTED)',
    description:
      'Yalnızca onaylı müşteriler giriş yaparak talep açar. Misafir talebi kapalıdır.',
  },
  {
    value: 'OPEN',
    label: 'Açık (OPEN)',
    description:
      'E-posta adresini doğrulayan herkes misafir olarak talep açabilir.',
  },
] as const

const HOURS = '1 ile 168 arasında bir tam sayı girin.'
const schema = z.object({
  name: requiredText('Şirket adı', 100),
  customerAccessMode: z.enum(['RESTRICTED', 'OPEN'], {
    error: 'Bir erişim modu seçin.',
  }),
  autoCloseHours: z
    .number({ error: HOURS })
    .int(HOURS)
    .min(1, HOURS)
    .max(168, HOURS),
})
type Values = z.infer<typeof schema>

export function SettingsPage() {
  const { companyId } = useStaffPrincipal()
  const company = useQuery(companySettingsQuery(companyId))

  return (
    <div className="max-w-xl space-y-6">
      <PageHeader title="Şirket Ayarları" />
      {company.data ? (
        <>
          <SettingsForm key={company.data.id} company={company.data} />
          <PortalAddress companyId={company.data.id} />
        </>
      ) : company.isError ? (
        <QueryError
          error={company.error}
          onRetry={() => void company.refetch()}
        />
      ) : (
        <LoadingState />
      )}
    </div>
  )
}

function SettingsForm({ company }: { company: Company }) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const queryClient = useQueryClient()
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: company.name,
      customerAccessMode:
        company.customerAccessMode === 'SITE_ACCOUNT'
          ? undefined
          : company.customerAccessMode,
      autoCloseHours: company.autoCloseHours,
    },
  })
  const mutation = useMutation({
    mutationFn: (values: Values) => updateCompany(company.id, values),
    onSuccess: (updated) => {
      queryClient.setQueryData(
        companySettingsQuery(company.id).queryKey,
        updated,
      )
      // Menüdeki şirket adı ve public sayfalar yeni değeri okusun.
      void queryClient.invalidateQueries({
        queryKey: [...sessionKey('staff'), 'me'],
      })
      void queryClient.invalidateQueries({ queryKey: companyKeys.all })
    },
    onError: (error) =>
      applyFieldErrors<keyof Values>(
        error,
        {
          name: 'name',
          customerAccessMode: 'customerAccessMode',
          autoCloseHours: 'autoCloseHours',
        },
        setError,
      ),
  })
  const send = useSingleFlight((values: Values) =>
    mutation.mutateAsync(values).catch(() => {}),
  )

  return (
    <form
      noValidate
      className="space-y-5"
      onChange={() => mutation.isSuccess && mutation.reset()}
      onSubmit={(event) => void handleSubmit(send)(event)}
    >
      <TextField
        id="name"
        label="Şirket adı"
        error={errors.name?.message}
        {...register('name')}
      />
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-medium">
          Müşteri erişim modu
        </legend>
        {MODES.map(({ value, label, description }) => (
          <label
            key={value}
            className="flex gap-3 rounded-lg border p-3 has-checked:border-primary"
          >
            <input
              type="radio"
              value={value}
              aria-describedby={`mode-${value}`}
              className="mt-1 accent-primary"
              {...register('customerAccessMode')}
            />
            <span className="space-y-1">
              <span className="block text-sm font-medium">{label}</span>
              <span
                id={`mode-${value}`}
                className="block text-sm text-muted-foreground"
              >
                {description}
              </span>
            </span>
          </label>
        ))}
        {errors.customerAccessMode && (
          <p className="text-sm text-destructive">
            {errors.customerAccessMode.message}
          </p>
        )}
      </fieldset>
      <TextField
        id="autoCloseHours"
        type="number"
        min={1}
        max={168}
        label="Otomatik kapatma süresi (saat)"
        hint="Çözülen talep bu süre sonunda kapanır. Yalnızca bundan sonra çözülecek taleplere uygulanır."
        error={errors.autoCloseHours?.message}
        {...register('autoCloseHours', { valueAsNumber: true })}
      />
      <FormError error={mutation.error} />
      {mutation.isSuccess && (
        <p role="status" className="text-sm text-success">
          Ayarlar kaydedildi.
        </p>
      )}
      <SubmitButton pending={mutation.isPending}>Kaydet</SubmitButton>
    </form>
  )
}
