import { api } from '@/lib/api/api'

import { sessionClients } from './clients'
import type { TicketTarget } from './return-to'
import { SESSION_REQUEST } from './session-refresh'
import { sessionStore } from './session-store'
import type {
  CompanySessionType,
  DeviceSession,
  Membership,
  Memberships,
  MembershipType,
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * 202 döner; yanıt hesabın varlığını belli etmez. Hedef talep e-postayla
 * taşınır, böylece bağlantı başka cihazda açılsa da talebe dönülür.
 */
export const requestAccountLink = (
  kind: 'setup' | 'reset',
  email: string,
  target?: TicketTarget | null,
) =>
  api.post<{ message: string }>(
    kind === 'setup'
      ? '/auth/account/setup-requests'
      : '/auth/account/password-reset-requests',
    // Bozulmuş bir kayıt isteği 400'e düşürmesin.
    target && UUID.test(target.companyId) && UUID.test(target.ticketId)
      ? { email, target }
      : { email },
  )

/** Bağlantıdaki token ile hesabı oluşturur ve oturum açar. */
export const setUpAccount = (token: string, password: string) =>
  api.post<SessionResponse & { target?: TicketTarget }>(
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

/**
 * Hesabın tüm oturumları kapanır. Bağlantı bir talep için istendiyse 200 ile
 * hedefi, aksi halde 204 döner.
 */
export const resetAccountPassword = (token: string, password: string) =>
  api.post<{ target: TicketTarget } | undefined>(
    '/auth/account/password-resets',
    { token, password },
  )

export const listMemberships = (signal?: AbortSignal) =>
  sessionClients.account.get<Memberships>('/auth/memberships', { signal })

const membershipBody = ({ type, companyId }: Membership) => ({
  type,
  companyId,
})

export const claimMembership = (membership: Membership) =>
  sessionClients.account.post<void>(
    '/auth/memberships/claims',
    membershipBody(membership),
  )

export const declineMembership = (membership: Membership) =>
  sessionClients.account.post<void>(
    '/auth/memberships/declines',
    membershipBody(membership),
  )

/** Seçilen üyeliğin oturumunu hesaptan açar. */
export async function enterContext(type: MembershipType, companyId: string) {
  const { accessToken } = await sessionClients.account.post<SessionResponse>(
    '/auth/context',
    { type, companyId },
  )
  sessionStore.set(type, accessToken, true)
}

/** 202 döner; adres ancak yeni adresteki bağlantıyla değişir. */
export const requestAccountEmailChange = (email: string, password: string) =>
  sessionClients.account.post<{ message: string }>(
    '/auth/account/email-change-requests',
    { email, password },
  )

export const confirmAccountEmailChange = (token: string) =>
  api.post<{ detachedCompanies: string[] }>('/auth/account/email-changes', {
    token,
  })
