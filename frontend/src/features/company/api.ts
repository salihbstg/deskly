import { api } from '@/lib/api/api'

import type {
  CreateCompanyRequest,
  CreatedCompany,
  PublicCategory,
  PublicCompany,
} from './types'

export const getPublicCompany = (companyId: string, signal?: AbortSignal) =>
  api.get<PublicCompany>(`/public/companies/${encodeURIComponent(companyId)}`, {
    signal,
  })

export const getPublicCategories = (companyId: string, signal?: AbortSignal) =>
  api.get<PublicCategory[]>(
    `/public/companies/${encodeURIComponent(companyId)}/categories`,
    { signal },
  )

export const createCompany = (body: CreateCompanyRequest) =>
  api.post<CreatedCompany>('/companies', body)
