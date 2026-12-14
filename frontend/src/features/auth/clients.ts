import { apiBaseUrl } from '@/lib/api/api'
import { createApiClient } from '@/lib/api/client'

import { sessionStore } from './session-store'
import type { SessionType } from './types'

const createSessionClient = (type: SessionType) =>
  createApiClient({
    baseUrl: apiBaseUrl,
    getToken: () => sessionStore.getToken(type),
    // Misafirde TOKEN_EXPIRED ve INVALID_TOKEN dışındaki 401, erişimin
    // sunucuda sonlandırıldığını gösterir; hangi nedenle olduğunu söylemez.
    onUnauthorized: (token, code) =>
      sessionStore.clearIfCurrent(
        type,
        token,
        type === 'guest' && code === 'UNAUTHORIZED' ? 'revoked' : undefined,
      ),
  })

/** Kimlikli istekler oturum türünün istemcisiyle yapılır. */
export const sessionClients = {
  staff: createSessionClient('staff'),
  customer: createSessionClient('customer'),
  guest: createSessionClient('guest'),
}
