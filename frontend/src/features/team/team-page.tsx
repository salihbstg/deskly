import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { FormDialog } from '@/components/shared/form-dialog'
import { FormError } from '@/components/shared/form-error'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useStaffPrincipal } from '@/features/auth/principal'
import { sessionKey } from '@/features/auth/queries'
import { formatDateTime } from '@/features/tickets/format'
import { QueryError } from '@/features/tickets/query-error'

import { activateUser, deactivateUser, usersQuery, type StaffUser } from './api'
import { ROLE_LABELS } from './roles'
import { UserForm } from './user-form'

export function TeamPage() {
  const { userId } = useStaffPrincipal()
  const queryClient = useQueryClient()
  const users = useQuery(usersQuery())
  // null: yeni kayıt; undefined: form kapalı.
  const [editing, setEditing] = useState<StaffUser | null>()
  const [deactivating, setDeactivating] = useState<StaffUser>()
  const status = useMutation({
    mutationFn: (user: StaffUser) =>
      (user.isActive ? deactivateUser : activateUser)(user.id),
    onSettled: () => {
      setDeactivating(undefined)
      return queryClient.invalidateQueries({ queryKey: sessionKey('staff') })
    },
  })
  const add = (
    <Button onClick={() => setEditing(null)}>
      <Plus aria-hidden="true" />
      Yeni çalışan
    </Button>
  )

  return (
    <div className="space-y-4">
      <PageHeader
        title="Çalışanlar"
        description="Şirketinizin personel hesapları."
        actions={add}
      />
      <FormError error={status.error} />
      {users.isPending ? (
        <LoadingState />
      ) : users.isError ? (
        <QueryError error={users.error} onRetry={() => void users.refetch()} />
      ) : !users.data.length ? (
        <EmptyState title="Henüz çalışan yok" action={add} />
      ) : (
        <ul aria-label="Çalışan listesi" className="divide-y rounded-lg border">
          {users.data.map((user) => (
            <li
              key={user.id}
              className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  <span className="wrap-anywhere">{user.fullName}</span>
                  <Badge variant="outline">{ROLE_LABELS[user.role]}</Badge>
                  <Badge variant={user.isActive ? 'success' : 'secondary'}>
                    {user.isActive ? 'Aktif' : 'Devre dışı'}
                  </Badge>
                </p>
                <p className="text-xs break-all text-muted-foreground">
                  {user.email} · Eklenme: {formatDateTime(user.createdAt)}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={`Düzenle: ${user.fullName}`}
                  onClick={() => setEditing(user)}
                >
                  Düzenle
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={status.isPending}
                  aria-label={`${user.isActive ? 'Devre dışı bırak' : 'Etkinleştir'}: ${user.fullName}`}
                  onClick={() =>
                    user.isActive ? setDeactivating(user) : status.mutate(user)
                  }
                >
                  {user.isActive ? 'Devre dışı bırak' : 'Etkinleştir'}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing !== undefined && (
        <FormDialog
          title={editing ? 'Çalışanı düzenle' : 'Yeni çalışan'}
          description={
            editing
              ? undefined
              : 'Davet e-postası gönderilmez; çalışan portal adresinden giriş bağlantısı ister.'
          }
          onClose={() => setEditing(undefined)}
        >
          <UserForm
            user={editing ?? undefined}
            onDone={() => setEditing(undefined)}
          />
        </FormDialog>
      )}
      <ConfirmDialog
        open={!!deactivating}
        onOpenChange={(open) => !open && setDeactivating(undefined)}
        title="Hesap devre dışı bırakılsın mı?"
        description={
          deactivating?.id === userId
            ? 'Bu sizin hesabınız: oturumunuz kapanır.'
            : `${deactivating?.fullName ?? ''} giriş yapamaz; atanmış talepleri devredilir.`
        }
        confirmLabel="Devre dışı bırak"
        destructive
        pending={status.isPending}
        onConfirm={() => status.mutate(deactivating!)}
      />
    </div>
  )
}
