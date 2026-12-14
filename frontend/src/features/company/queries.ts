import { queryOptions } from '@tanstack/react-query'

import { getPublicCategories, getPublicCompany } from './api'

/** Anahtar düzeni: [feature, kapsam, ...parametreler]. */
export const companyKeys = {
  all: ['company'] as const,
  public: (companyId: string) =>
    [...companyKeys.all, 'public', companyId] as const,
}

export const publicCompanyQuery = (companyId: string) =>
  queryOptions({
    queryKey: companyKeys.public(companyId),
    queryFn: ({ signal }) => getPublicCompany(companyId, signal),
  })

export const publicCategoriesQuery = (companyId: string) =>
  queryOptions({
    queryKey: [...companyKeys.public(companyId), 'categories'],
    queryFn: ({ signal }) => getPublicCategories(companyId, signal),
  })
