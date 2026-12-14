import { zodResolver } from '@hookform/resolvers/zod'
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'

import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Pagination } from '@/components/shared/pagination'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { formatDateTime } from '@/features/tickets/format'
import { QueryError } from '@/features/tickets/query-error'
import { applyFieldErrors, emailSchema } from '@/lib/form'
import * as z from '@/lib/zod'

import {
  blockedEmailsQuery,
  blockEmail,
  customerKeys,
  unblockEmail,
  type BlockedEmail,
} from './api'
import { Notice, type NoticeValue } from './notice'

const schema = z.object({ email: emailSchema })
type Values = z.infer<typeof schema>

/** Engel, müşteri listesindeki durumu da değiştirir. */
function useRefresh() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: customerKeys.all })
    return queryClient.invalidateQueries({ queryKey: customerKeys.blocked })
  }
}

export function BlockedEmailsPage() {
  const refresh = useRefresh()
  const [page, setPage] = useState(1)
  const [removing, setRemoving] = useState<BlockedEmail>()
  const [notice, setNotice] = useState<NoticeValue>()
  const blocked = useQuery({
    ...blockedEmailsQuery(page),
    placeholderData: keepPreviousData,
  })
  const remove = useMutation({
    mutationFn: (entry: BlockedEmail) => unblockEmail(entry.id),
    onMutate: () => setNotice(undefined),
    onSuccess: () => {
      setNotice({ ok: 'Engel kaldırıldı.' })
      // Sayfadaki son kayıt silindiyse öncekine dönülür.
      if (blocked.data?.data.length === 1 && page > 1) setPage(page - 1)
    },
    onError: (error) => setNotice({ error }),
    onSettled: () => {
      setRemoving(undefined)
      return refresh()
    },
  })

  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader
        title="Engellenen adresler"
        description="Engelli adres yeni talep açamaz ve mesaj gönderemez. Müşteri hesabı olmayan (misafir) adresler de engellenebilir."
      />
      <BlockForm onResult={setNotice} />
      <Notice value={notice} />

      {blocked.isPending ? (
        <LoadingState />
      ) : blocked.isError ? (
        <QueryError
          error={blocked.error}
          onRetry={() => void blocked.refetch()}
        />
      ) : !blocked.data.data.length ? (
        <EmptyState title="Engellenen adres yok" />
      ) : (
        <ul aria-label="Engel listesi" className="divide-y rounded-lg border">
          {blocked.data.data.map((entry) => (
            <li
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-3 p-3"
            >
              <div className="min-w-0">
                <p className="font-medium break-all">{entry.email}</p>
                <p className="text-xs text-muted-foreground">
                  Engellenme: {formatDateTime(entry.createdAt)}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={remove.isPending}
                aria-label={`Engeli kaldır: ${entry.email}`}
                onClick={() => setRemoving(entry)}
              >
                Engeli kaldır
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Pagination
        page={page}
        totalPages={blocked.data?.meta.totalPages ?? 1}
        onChange={setPage}
      />
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(undefined)}
        title="Engel kaldırılsın mı?"
        description={`${removing?.email ?? ''} yeniden talep açıp mesaj gönderebilir.`}
        confirmLabel="Engeli kaldır"
        pending={remove.isPending}
        onConfirm={() => remove.mutate(removing!)}
      />
    </div>
  )
}

function BlockForm({
  onResult,
}: {
  onResult: (notice: NoticeValue) => void
}) {
  // React Hook Form formState'i yerinde değiştirir; derleyici önbelleğe almasın.
  'use no memo'
  const refresh = useRefresh()
  const [pendingEmail, setPendingEmail] = useState<string>()
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '' },
  })
  const mutation = useMutation({
    mutationFn: (email: string) => blockEmail(email),
    onMutate: () => onResult(undefined),
    onSuccess: ({ email }) => {
      reset()
      onResult({ ok: `${email} engellendi.` })
    },
    onError: (error) => {
      applyFieldErrors<keyof Values>(error, { email: 'email' }, setError)
      onResult({ error })
    },
    onSettled: () => {
      setPendingEmail(undefined)
      return refresh()
    },
  })

  return (
    <>
      <form
        noValidate
        className="flex flex-col gap-3 sm:flex-row sm:items-start"
        onSubmit={(event) =>
          void handleSubmit(({ email }) => setPendingEmail(email))(event)
        }
      >
        <div className="flex-1">
          <TextField
            id="email"
            type="email"
            label="Engellenecek e-posta"
            error={errors.email?.message}
            {...register('email')}
          />
        </div>
        <SubmitButton pending={mutation.isPending} className="sm:mt-5.5">
          Engelle
        </SubmitButton>
      </form>
      <ConfirmDialog
        open={!!pendingEmail}
        onOpenChange={(open) => !open && setPendingEmail(undefined)}
        title="E-posta adresi engellensin mi?"
        description={`${pendingEmail ?? ''} yeni talep açamaz ve mesaj gönderemez.`}
        confirmLabel="Adresi engelle"
        destructive
        pending={mutation.isPending}
        onConfirm={() => mutation.mutate(pendingEmail!)}
      />
    </>
  )
}
