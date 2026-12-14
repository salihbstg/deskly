import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'

import { FormError } from '@/components/shared/form-error'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { applyFieldErrors, emailSchema, requiredText } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

import {
  createCustomer,
  customerKeys,
  updateCustomer,
  type Customer,
} from './api'

const schema = z.object({
  fullName: requiredText('Ad soyad', 150),
  email: emailSchema,
})
type Values = z.infer<typeof schema>

/** `customer` verilirse düzenler, verilmezse ekler. */
export function CustomerForm({
  customer,
  onDone,
}: {
  customer?: Customer
  onDone: (message: string) => void
}) {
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
      fullName: customer?.fullName ?? '',
      email: customer?.email ?? '',
    },
  })
  const mutation = useMutation({
    mutationFn: async ({ fullName, email }: Values) => {
      if (!customer) {
        await createCustomer({ fullName, email })
        return 'Müşteri eklendi ve onaylandı. E-posta gönderilmez; müşteri portal adresinden giriş bağlantısı ister.'
      }
      // Adres yalnızca değiştiyse gönderilir: aynısı bekleyen isteği iptal eder.
      const changed = email.toLowerCase() !== customer.email
      await updateCustomer(customer.id, {
        fullName,
        ...(changed && { email }),
      })
      return changed
        ? 'Doğrulama e-postası sıraya alındı. Yeni adres doğrulanana kadar mevcut adres geçerlidir.'
        : 'Müşteri güncellendi.'
    },
    onSuccess: onDone,
    onError: (error) =>
      applyFieldErrors<keyof Values>(
        error,
        { fullName: 'fullName', email: 'email' },
        setError,
      ),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  })
  const send = useSingleFlight((values: Values) =>
    mutation.mutateAsync(values).catch(() => {}),
  )

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => void handleSubmit(send)(event)}
    >
      <TextField
        id="fullName"
        label="Ad soyad"
        error={errors.fullName?.message}
        {...register('fullName')}
      />
      <TextField
        id="email"
        type="email"
        label="E-posta"
        hint={
          customer
            ? 'Adres değişikliği, yeni adresten doğrulanınca geçerli olur.'
            : undefined
        }
        error={errors.email?.message}
        {...register('email')}
      />
      <FormError error={mutation.error} />
      <SubmitButton pending={mutation.isPending} className="w-full">
        {customer ? 'Kaydet' : 'Ekle'}
      </SubmitButton>
    </form>
  )
}
