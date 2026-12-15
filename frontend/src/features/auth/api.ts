import { api } from '@/lib/api/api'

import { sessionClients } from './clients'
import { SESSION_REQUEST } from './session-refresh'
import type {
  CompanySessionType,
  DeviceSession,
  PrincipalMap,
  SessionResponse,
  SessionType,
} from './types'

const SESSION_PATHS: Record<CompanySessionType, string> = {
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
export const createSession = (type: CompanySessionType, token: string) =>
  api.post<SessionResponse>(SESSION_PATHS[type], { token }, SESSION_REQUEST)

/** Başarıda 204 döner. */
export const confirmEmailChange = (token: string) =>
  api.post<void>('/auth/email-change-confirmations', { token })

export const getMe = <T extends SessionType>(type: T, signal?: AbortSignal) =>
  sessionClients[type].get<PrincipalMap[T]>(
    type === 'account' ? '/auth/account/me' : '/me',
    { signal },
  )

type AccountSessionType = Exclude<SessionType, 'guest'>

export const listSessions = (type: AccountSessionType, signal?: AbortSignal) =>
  sessionClients[type].get<DeviceSession[]>('/auth/sessions', { signal })

export const revokeSession = (type: AccountSessionType, id: string) =>
  sessionClients[type].delete(`/auth/sessions/${id}`, {
    credentials: 'include',
  })

export const revokeAllSessions = (type: AccountSessionType) =>
  sessionClients[type].delete('/auth/sessions', { credentials: 'include' })

/** 202 döner; yanıt hesabın varlığını belli etmez. */
export const requestAccountLink = (kind: 'setup' | 'reset', email: string) =>
  api.post<{ message: string }>(
    kind === 'setup'
      ? '/auth/account/setup-requests'
      : '/auth/account/password-reset-requests',
    { email },
  )

/** Bağlantıdaki token ile hesabı oluşturur ve oturum açar. */
export const setUpAccount = (token: string, password: string) =>
  api.post<SessionResponse>(
    '/auth/account/setup',
    { token, password },
    SESSION_REQUEST,
  )

export const accountSignIn = (email: string, password: string) =>
  api.post<SessionResponse>(
    '/auth/account/sessions',
    { email, password },
    SESSION_REQUEST,
  )

/** Başarıda 204 döner; hesabın tüm oturumları kapanır. */
export const resetAccountPassword = (token: string, password: string) =>
  api.post<void>('/auth/account/password-resets', { token, password })
