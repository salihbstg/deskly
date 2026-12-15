import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingState } from '@/components/shared/loading-state'
import { Button } from '@/components/ui/button'
import { formatDateTime } from '@/features/tickets/format'

import { listSessions, revokeAllSessions, revokeSession } from './api'
import { describeDevice } from './device-name'
import { sessionKey } from './queries'
import { forgetReturnTo } from './return-to'
import { sessionStore } from './session-store'
import type { SessionType } from './types'

/** Hesabın açık oturumları; misafirin hesabı olmadığı için yoktur. */
export function SessionList({ type }: { type: Exclude<SessionType, 'guest'> }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const queryKey = [...sessionKey(type), 'devices']
  const sessions = useQuery({
    queryKey,
    queryFn: ({ signal }) => listSessions(type, signal),
  })
  const revoke = useMutation({
    mutationFn: (id: string) => revokeSession(type, id),
    // Başka yerde kapanmış oturum (404) listeden de düşsün.
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  })
  const revokeAll = useMutation({
    mutationFn: () => revokeAllSessions(type),
    onSuccess: () => {
      forgetReturnTo(type)
      // Hesaptan açılan panelde kapatılanlar hesap oturumlarıdır.
      sessionStore.signOut(
        sessionStore.contextCompany(type) ? 'account' : type,
      )
    },
  })
  const error = revoke.error ?? revokeAll.error

  return (
    <section aria-labelledby="sessions-title" className="space-y-3">
      <h2 id="sessions-title" className="font-semibold">
        Açık oturumlar
      </h2>
      {sessions.isPending ? (
        <LoadingState />
      ) : sessions.isError ? (
        <ErrorState
          message={sessions.error.message}
          onRetry={() => void sessions.refetch()}
        />
      ) : (
        <ul className="divide-y rounded-lg border">
          {sessions.data.map((session) => (
            <li
              key={session.id}
              className="flex flex-wrap items-center justify-between gap-2 p-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium break-words">
                  {describeDevice(session.userAgent)}
                </p>
                <p className="text-xs text-muted-foreground">
                  Son kullanım: {formatDateTime(session.lastUsedAt)}
                </p>
              </div>
              {session.current ? (
                <span className="text-xs text-muted-foreground">Bu cihaz</span>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(session.id)}
                >
                  Oturumu kapat
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Tüm cihazlardan çıkılsın mı?"
        description="Bu cihaz dahil tüm oturumlarınız kapatılır; yeniden giriş yapmanız gerekir."
        confirmLabel="Tümünden çık"
        destructive
        pending={revokeAll.isPending}
        onConfirm={() => revokeAll.mutate()}
        trigger={
          <Button variant="outline" size="sm">
            Tüm cihazlardan çıkış yap
          </Button>
        }
      />
    </section>
  )
}
