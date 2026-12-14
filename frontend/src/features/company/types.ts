export type CustomerAccessMode = 'RESTRICTED' | 'OPEN' | 'SITE_ACCOUNT'

/** GET /public/companies/:companyId */
export interface PublicCompany {
  id: string
  name: string
  customerAccessMode: CustomerAccessMode
}

/** POST /companies gövdesi. */
export interface CreateCompanyRequest {
  name: string
  founder: {
    fullName: string
    email: string
  }
}

/** POST /companies yanıtı; tarihler ISO 8601 metnidir. */
export interface CreatedCompany {
  id: string
  name: string
  isActive: boolean
  customerAccessMode: CustomerAccessMode
  autoCloseHours: number
  createdAt: string
  updatedAt: string
  founder: {
    id: string
    email: string
    fullName: string
  }
}

/** GET /public/companies/:companyId/categories (sayfalanmaz). */
export interface PublicCategory {
  id: string
  name: string
}

/** GET/PATCH /companies/:id (yalnızca Founder). */
export type Company = Omit<CreatedCompany, 'founder'>

export type CompanySettings = Pick<
  Company,
  'name' | 'customerAccessMode' | 'autoCloseHours'
>
