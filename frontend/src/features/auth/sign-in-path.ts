import type { SessionType } from './types'

const PAGES: Record<SessionType, string> = {
  staff: 'staff-login',
  customer: 'login',
  guest: 'access',
}

export const signInPath = (type: SessionType, companyId: string) =>
  `/c/${encodeURIComponent(companyId)}/${PAGES[type]}`
