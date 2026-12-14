import { sessionClients } from '@/features/auth/clients'
import { sessionKey } from '@/features/auth/queries'

import type { Company, CompanySettings } from './types'

const client = sessionClients.staff
const path = (id: string) => `/companies/${encodeURIComponent(id)}`

export const companySettingsQuery = (id: string) => ({
  queryKey: [...sessionKey('staff'), 'company', id],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    client.get<Company>(path(id), { signal }),
})

export const updateCompany = (id: string, body: CompanySettings) =>
  client.patch<Company>(path(id), body)
