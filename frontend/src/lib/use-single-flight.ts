import { useRef } from 'react'

/**
 * İstek sürerken gelen ikinci çağrıyı yok sayar. Buton durumu bir sonraki
 * render'da güncellendiği için tekrar gönderimi tek başına engelleyemez.
 */
export function useSingleFlight<T>(run: (value: T) => Promise<unknown>) {
  const busy = useRef(false)
  return async (value: T) => {
    if (busy.current) return
    busy.current = true
    try {
      await run(value)
    } finally {
      busy.current = false
    }
  }
}
