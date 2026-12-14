import { resolveApiBaseUrl } from './base-url'
import { createApiClient } from './client'

export const apiBaseUrl = resolveApiBaseUrl(import.meta.env.VITE_API_URL, {
  production: import.meta.env.PROD,
})

/**
 * Kimliksiz istemci (public endpoint'ler). Kimlikli istekler için
 * features/auth/clients.ts kullanılır.
 */
export const api = createApiClient({ baseUrl: apiBaseUrl })
