/** Her oturum türünün token'ı ve çerezi ayrıdır. */
export const COMPANY_SESSION_TYPES = ['staff', 'customer', 'guest'] as const
/** 'account' sistem genelindeki hesaptır; şirketi yoktur. */
export const SESSION_TYPES = [...COMPANY_SESSION_TYPES, 'account'] as const

export type SessionType = (typeof SESSION_TYPES)[number]
export type CompanySessionType = (typeof COMPANY_SESSION_TYPES)[number]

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

/** GET /auth/account/me yanıtı. */
export interface AccountPrincipal {
  type: 'ACCOUNT'
  accountId: string
  email: string
}

export interface PrincipalMap {
  staff: StaffPrincipal
  customer: CustomerPrincipal
  guest: GuestPrincipal
  account: AccountPrincipal
}

export type Principal = PrincipalMap[SessionType]

/** POST .../sessions yanıtı. */
export interface SessionResponse {
  accessToken: string
  tokenType: 'Bearer'
}

/** GET /auth/sessions öğesi. */
export interface DeviceSession {
  id: string
  userAgent: string | null
  createdAt: string
  lastUsedAt: string
  current: boolean
}

export type MembershipType = 'staff' | 'customer'

export interface Membership {
  type: MembershipType
  companyId: string
  companyName: string
  /** Yalnızca bağlı personel üyeliğinde. */
  role?: StaffRole
}

/** GET /auth/memberships yanıtı. */
export interface Memberships {
  memberships: Membership[]
  /** Aynı adresli, onay bekleyen kayıtlar. */
  pending: Membership[]
}
