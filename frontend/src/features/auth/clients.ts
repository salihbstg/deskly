import { apiBaseUrl } from '@/lib/api/api'
import { createApiClient } from '@/lib/api/client'

import { renewToken, requestToken } from './session-refresh'
import { sessionStore, type GuestEndReason } from './session-store'
import type { SessionType } from './types'

const GUEST_END_REASONS: Partial<Record<string, GuestEndReason>> = {
  TICKET_CLOSED: 'closed',
  UNAUTHORIZED: 'revoked',
}

const createSessionClient = (type: SessionType) =>
  createApiClient({
    baseUrl: apiBaseUrl,
    getToken: () => requestToken(type),
    renewToken: (expired) => renewToken(type, expired),
    // Misafirde 401 TICKET_CLOSED kapanmayı, UNAUTHORIZED ise nedeni
    // bildirilmeyen bir sonlanmayı gösterir.
    onUnauthorized: (token, code) =>
      sessionStore.clearIfCurrent(
        type,
        token,
        type === 'guest' ? GUEST_END_REASONS[code] : undefined,
      ),
  })

/** Kimlikli istekler oturum türünün istemcisiyle yapılır. */
export const sessionClients = {
  staff: createSessionClient('staff'),
  customer: createSessionClient('customer'),
  guest: createSessionClient('guest'),
  account: createSessionClient('account'),
}
