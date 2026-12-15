import '@testing-library/jest-dom/vitest'

import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'

import { sessionStore } from '@/features/auth/session-store'
import { SESSION_TYPES } from '@/features/auth/types'

import { server } from './server'

// jsdom'da olmayan, Radix Select'in kullandığı tarayıcı API'leri.
if (typeof Element !== 'undefined') {
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.releasePointerCapture ??= () => {}
  Element.prototype.scrollIntoView ??= () => {}
}

// Ayrı yüklenen (lazy) sayfaların ilk derlemesi 1 sn'yi aşabilir.
configure({ asyncUtilTimeout: 3000 })

// Karşılığı olmayan her istek hatadır: testler gerçek backend'e ulaşamaz.
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))

afterEach(() => {
  vi.restoreAllMocks()
  server.resetHandlers()
  cleanup()
  // node ortamındaki testlerde window yoktur.
  if (globalThis.window) {
    // Bellekteki access token'lar sonraki teste kalmasın.
    SESSION_TYPES.forEach(sessionStore.clear)
    window.localStorage.clear()
  }
})

afterAll(() => server.close())
