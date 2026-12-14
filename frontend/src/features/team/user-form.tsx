import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useController, useForm } from 'react-hook-form'

import { FormError } from '@/components/shared/form-error'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { sessionKey } from '@/features/auth/queries'
import { applyFieldErrors, emailSchema, requiredText } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

import { changeRole, createUser, updateUser, type StaffUser } from './api'
import { ROLE_LABELS } from './roles'

const schema = z.object({
  fullName: requiredText('Ad soyad', 150),
  email: emailSchema,
  role: z.enum(['FOUNDER', 'EMPLOYEE']),
})
type Values = z.infer<typeof schema>

/** `user` verilirse düzenler, verilmezse ekler. */
export function UserForm({
  user,
  onDone,
}: {
  user?: StaffUser
  onDone: () => void
}) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const queryClient = useQueryClient()
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      fullName: user?.fullName ?? '',
      email: user?.email ?? '',
      role: user?.role ?? 'EMPLOYEE',
    },
  })
  const {
    field: { value: role, onChange: selectRole },
  } = useController({ control, name: 'role' })

  const mutation = useMutation({
    mutationFn: async (values: Values) => {
      if (!user) return void (await createUser(values))
      const { fullName, email } = values
      if (fullName !== user.fullName || email !== user.email) {
        await updateUser(user.id, { fullName, email })
      }
      if (values.role !== user.role) await changeRole(user.id, values.role)
    },
    onSuccess: onDone,
    onError: (error) =>
      applyFieldErrors<keyof Values>(
        error,
        { fullName: 'fullName', email: 'email', role: 'role' },
        setError,
      ),
    // Kendi rolü değişmiş veya atamalar taşınmış olabilir.
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: sessionKey('staff') }),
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
        hint="Giriş bağlantıları bu adrese gönderilir."
        error={errors.email?.message}
        {...register('email')}
      />
      <div className="space-y-2">
        <Label htmlFor="role">Rol</Label>
        <Select value={role} onValueChange={selectRole}>
          <SelectTrigger id="role" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(ROLE_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <FormError error={mutation.error} />
      <SubmitButton pending={mutation.isPending} className="w-full">
        {user ? 'Kaydet' : 'Ekle'}
      </SubmitButton>
    </form>
  )
}
