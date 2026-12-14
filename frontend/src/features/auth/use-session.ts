import { useQuery } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import { decodeToken } from './jwt'
import { meQuery } from './queries'
import { sessionStore } from './session-store'
import type { PrincipalMap, SessionType } from './types'

export type SessionState<T extends SessionType> =
  | { status: 'anonymous' }
  | { status: 'loading' }
  | { status: 'error'; error: Error; retry: () => void }
  | { status: 'authenticated'; principal: PrincipalMap[T] }

/** Token'ın varlığı yeterli değildir: oturum GET /me ile doğrulanır. */
export function useSession<T extends SessionType>(type: T): SessionState<T> {
  const token = useSyncExternalStore(sessionStore.subscribe, () =>
    sessionStore.peek(type),
  )
  const claims = token ? decodeToken(token) : null
  const query = useQuery(meQuery(type, claims))

  if (!claims) return { status: 'anonymous' }
  // Arka plan yenilemesi başarısız olsa da doğrulanmış oturum korunur.
  if (query.data) return { status: 'authenticated', principal: query.data }
  if (query.isError) {
    return {
      status: 'error',
      error: query.error,
      retry: () => void query.refetch(),
    }
  }
  return { status: 'loading' }
}
