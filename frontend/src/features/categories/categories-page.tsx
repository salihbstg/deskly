import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'

import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { FormDialog } from '@/components/shared/form-dialog'
import { FormError } from '@/components/shared/form-error'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { sessionKey } from '@/features/auth/queries'
import { companyKeys } from '@/features/company/queries'
import { QueryError } from '@/features/tickets/query-error'
import { categoriesQuery } from '@/features/tickets/staff/queries'
import type { CategoryRef } from '@/features/tickets/types'
import { applyFieldErrors, requiredText } from '@/lib/form'
import { useSingleFlight } from '@/lib/use-single-flight'
import * as z from '@/lib/zod'

import { createCategory, deactivateCategory, renameCategory } from './api'

const schema = z.object({ name: requiredText('Kategori adı', 100) })
type Values = z.infer<typeof schema>

/** Personel listeleri ve public talep formu yeniden okusun. */
function useRefresh() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: companyKeys.all })
    return queryClient.invalidateQueries({ queryKey: sessionKey('staff') })
  }
}

export function CategoriesPage() {
  const refresh = useRefresh()
  const categories = useQuery(categoriesQuery())
  // null: yeni kayıt; undefined: form kapalı.
  const [editing, setEditing] = useState<CategoryRef | null>()
  const [deactivating, setDeactivating] = useState<CategoryRef>()
  const deactivate = useMutation({
    mutationFn: (category: CategoryRef) => deactivateCategory(category.id),
    onSettled: () => {
      setDeactivating(undefined)
      return refresh()
    },
  })
  const add = (
    <Button onClick={() => setEditing(null)}>
      <Plus aria-hidden="true" />
      Yeni kategori
    </Button>
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Kategoriler"
        description="Talep açarken seçilen konu başlıkları."
        actions={add}
      />
      <FormError error={deactivate.error} />
      {categories.isPending ? (
        <LoadingState />
      ) : categories.isError ? (
        <QueryError
          error={categories.error}
          onRetry={() => void categories.refetch()}
        />
      ) : !categories.data.length ? (
        <EmptyState
          title="Henüz kategori yok"
          description="Talep açılabilmesi için en az bir kategori gerekir."
          action={add}
        />
      ) : (
        <ul aria-label="Kategori listesi" className="divide-y rounded-lg border">
          {categories.data.map((category) => (
            <li
              key={category.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3"
            >
              <p className="flex min-w-0 items-center gap-2 font-medium">
                <span className="wrap-anywhere">{category.name}</span>
                {!category.isActive && (
                  <Badge variant="secondary">Pasif</Badge>
                )}
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Düzenle: ${category.name}`}
                  onClick={() => setEditing(category)}
                >
                  Düzenle
                </Button>
                {category.isActive && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Pasifleştir: ${category.name}`}
                    onClick={() => setDeactivating(category)}
                  >
                    Pasifleştir
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing !== undefined && (
        <FormDialog
          title={editing ? 'Kategoriyi düzenle' : 'Yeni kategori'}
          onClose={() => setEditing(undefined)}
        >
          <CategoryForm
            category={editing ?? undefined}
            onDone={() => setEditing(undefined)}
          />
        </FormDialog>
      )}
      <ConfirmDialog
        open={!!deactivating}
        onOpenChange={(open) => !open && setDeactivating(undefined)}
        title="Kategori pasifleştirilsin mi?"
        description="Yeni taleplerde seçilemez; mevcut talepler etkilenmez. Geri alınamaz."
        confirmLabel="Pasifleştir"
        destructive
        pending={deactivate.isPending}
        onConfirm={() => deactivate.mutate(deactivating!)}
      />
    </div>
  )
}

function CategoryForm({
  category,
  onDone,
}: {
  category?: CategoryRef
  onDone: () => void
}) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const refresh = useRefresh()
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { name: category?.name ?? '' },
  })
  const mutation = useMutation({
    mutationFn: ({ name }: Values) =>
      category ? renameCategory(category.id, name) : createCategory(name),
    onSuccess: onDone,
    onError: (error) =>
      applyFieldErrors<keyof Values>(error, { name: 'name' }, setError),
    onSettled: refresh,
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
        id="name"
        label="Kategori adı"
        error={errors.name?.message}
        {...register('name')}
      />
      <FormError error={mutation.error} />
      <SubmitButton pending={mutation.isPending} className="w-full">
        {category ? 'Kaydet' : 'Ekle'}
      </SubmitButton>
    </form>
  )
}
