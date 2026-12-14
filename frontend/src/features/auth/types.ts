/** Her oturum türünün token'ı ayrı saklanır. */
export const SESSION_TYPES = ['staff', 'customer', 'guest'] as const

export type SessionType = (typeof SESSION_TYPES)[number]

export type StaffRole = 'FOUNDER' | 'EMPLOYEE'

interface PrincipalBase {
  companyId: string
  companyName: string
}

/** GET /me yanıtları. */
export interface StaffPrincipal extends PrincipalBase {
  type: 'STAFF'
  userId: string
  role: StaffRole
  email: string
  fullName: string
}

export interface CustomerPrincipal extends PrincipalBase {
  type: 'CUSTOMER'
  customerId: string
  email: string
  fullName: string
}

export interface GuestPrincipal extends PrincipalBase {
  type: 'GUEST'
  ticketId: string
}

export interface PrincipalMap {
  staff: StaffPrincipal
  customer: CustomerPrincipal
  guest: GuestPrincipal
}

export type Principal = PrincipalMap[SessionType]

/** POST .../sessions yanıtı. */
export interface SessionResponse {
  accessToken: string
  tokenType: 'Bearer'
}
