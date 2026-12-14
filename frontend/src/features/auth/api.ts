import { api } from '@/lib/api/api'

import { sessionClients } from './clients'
import type { PrincipalMap, SessionResponse, SessionType } from './types'

const SESSION_PATHS: Record<SessionType, string> = {
  staff: '/auth/staff/sessions',
  customer: '/auth/customer/sessions',
  guest: '/auth/ticket-access-sessions',
}

const LINK_REQUEST_PATHS = {
  staff: '/auth/staff/login-requests',
  customer: '/auth/customer/login-requests',
  access: '/auth/ticket-access-requests',
  verify: '/auth/ticket-verification-requests',
}

export type LinkKind = keyof typeof LINK_REQUEST_PATHS

/** 202 döner; yanıt adresin kayıtlı olup olmadığını belli etmez. */
export const requestLink = (kind: LinkKind, companyId: string, email: string) =>
  api.post<{ message: string }>(LINK_REQUEST_PATHS[kind], { companyId, email })

/** E-posta bağlantısındaki tek kullanımlık token'ı tüketir. */
export const createSession = (type: SessionType, token: string) =>
  api.post<SessionResponse>(SESSION_PATHS[type], { token })

/** Başarıda 204 döner. */
export const confirmEmailChange = (token: string) =>
  api.post<void>('/auth/email-change-confirmations', { token })

export const getMe = <T extends SessionType>(type: T, signal?: AbortSignal) =>
  sessionClients[type].get<PrincipalMap[T]>('/me', { signal })
