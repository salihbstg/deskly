import type { CompanySessionType } from './types'

const PAGES: Record<CompanySessionType, string> = {
  staff: 'staff-login',
  customer: 'login',
  guest: 'access',
}

export const signInPath = (type: CompanySessionType, companyId: string) =>
  `/c/${encodeURIComponent(companyId)}/${PAGES[type]}`
