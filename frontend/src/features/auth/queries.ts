import { queryOptions } from '@tanstack/react-query'

import { ApiError } from '@/lib/api/api-error'

import { getMe } from './api'
import type { TokenClaims } from './jwt'
import type { SessionType } from './types'

/**
 * Kimlikli tüm query anahtarları bununla başlar: o türün token'ı değişince
 * veya silinince cache'leri de silinir.
 */
export const sessionKey = (type: SessionType) => ['session', type] as const

export const meQuery = <T extends SessionType>(
  type: T,
  claims: TokenClaims | null,
) =>
  queryOptions({
    queryKey: [...sessionKey(type), 'me', claims?.sub, claims?.exp],
    queryFn: async ({ signal }) => {
      const principal = await getMe(type, signal)
      if (principal?.type !== type.toUpperCase()) {
        throw new ApiError({
          status: 200,
          code: 'INVALID_RESPONSE',
          message: 'Sunucudan beklenmeyen bir yanıt alındı.',
        })
      }
      return principal
    },
    enabled: claims !== null,
    // Çevrimdışıyken sonsuz "yükleniyor" yerine hata ve tekrar dene gösterilir.
    networkMode: 'always',
  })
