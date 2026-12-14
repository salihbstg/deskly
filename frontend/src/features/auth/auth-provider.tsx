import { useQueryClient } from '@tanstack/react-query'
import { useEffect, type ReactNode } from 'react'

import { decodeToken } from './jwt'
import { sessionKey } from './queries'
import { sessionStore } from './session-store'
import { SESSION_TYPES, type SessionType } from './types'

/** setTimeout'un taşmadan kabul ettiği en büyük gecikme. */
const MAX_DELAY = 2 ** 31 - 1

/** Token değişince cache'i temizler; süresi dolan oturumu kendiliğinden kapatır. */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()

  useEffect(() => {
    const timers = new Map<SessionType, ReturnType<typeof setTimeout>>()

    const scheduleExpiry = (type: SessionType) => {
      clearTimeout(timers.get(type))
      // getToken süresi dolmuş token'ı siler ve dinleyicileri uyarır.
      const token = sessionStore.getToken(type)
      const claims = token ? decodeToken(token) : null
      if (!claims) return
      const delay = Math.min(claims.exp * 1000 - Date.now(), MAX_DELAY)
      timers.set(
        type,
        setTimeout(() => scheduleExpiry(type), delay),
      )
    }

    const unsubscribe = sessionStore.subscribe((type) => {
      queryClient.removeQueries({ queryKey: sessionKey(type) })
      scheduleExpiry(type)
    })
    SESSION_TYPES.forEach(scheduleExpiry)

    return () => {
      unsubscribe()
      timers.forEach((timer) => clearTimeout(timer))
    }
  }, [queryClient])

  return children
}
