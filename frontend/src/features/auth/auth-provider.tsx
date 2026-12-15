import { useQueryClient } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'

import { sessionKey } from './queries'
import { sessionStore } from './session-store'

/**
 * Oturum değişince veya kapanınca o türün cache'ini temizler. Access token'ın
 * yenilenmesi buraya gelmez.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()

  useEffect(
    () =>
      sessionStore.subscribe((type) => {
        queryClient.removeQueries({ queryKey: sessionKey(type) })
      }),
    [queryClient],
  )

  return children
}
