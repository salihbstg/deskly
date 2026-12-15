import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import { decodeToken } from './jwt'
import { meQuery, sessionKey } from './queries'
import { refreshSession } from './session-refresh'
import { sessionStore } from './session-store'
import type { PrincipalMap, SessionType } from './types'

export type SessionState<T extends SessionType> =
  | { status: 'anonymous' }
  | { status: 'loading' }
  | { status: 'error'; error: Error; retry: () => void }
  | { status: 'authenticated'; principal: PrincipalMap[T] }

/**
 * Token'ın varlığı yeterli değildir: oturum GET /me ile doğrulanır. Sayfa
 * yenilendiyse token önce refresh çereziyle geri alınır.
 */
export function useSession<T extends SessionType>(type: T): SessionState<T> {
  const token = useSyncExternalStore(sessionStore.subscribe, () =>
    sessionStore.peek(type),
  )
  const hint = useSyncExternalStore(sessionStore.subscribe, () =>
    sessionStore.hint(type),
  )
  const claims = token ? decodeToken(token) : null
  const restore = useQuery({
    queryKey: [...sessionKey(type), 'restore', hint],
    queryFn: () => refreshSession(type),
    enabled: !claims && hint !== null,
    // Token cache'te tutulmaz; her gereklilikte yeniden istenir.
    gcTime: 0,
    staleTime: 0,
    retry: false,
    networkMode: 'always',
  })
  const query = useQuery(meQuery(type, claims))

  // Arka plan yenilemesi başarısız olsa da doğrulanmış oturum korunur.
  if (claims && query.data) {
    return { status: 'authenticated', principal: query.data }
  }
  if (!claims && hint === null) return { status: 'anonymous' }
  const failed = claims ? query : restore
  if (failed.isError) {
    return {
      status: 'error',
      error: failed.error,
      retry: () => void failed.refetch(),
    }
  }
  return { status: 'loading' }
}
