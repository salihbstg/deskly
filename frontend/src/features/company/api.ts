import { sessionClients } from '@/features/auth/clients'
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

/** Kurucu, açık hesap oturumunun sahibidir. */
export const createCompany = (body: CreateCompanyRequest) =>
  sessionClients.account.post<CreatedCompany>('/companies', body)
