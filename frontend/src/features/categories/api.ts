import { sessionClients } from '@/features/auth/clients'

const client = sessionClients.staff
const path = (id: string) => `/categories/${encodeURIComponent(id)}`

export const createCategory = (name: string) =>
  client.post('/categories', { name })
export const renameCategory = (id: string, name: string) =>
  client.patch(path(id), { name })
/** Silmez, pasifleştirir; yeniden etkinleştiren bir uç yoktur. */
export const deactivateCategory = (id: string) => client.delete(path(id))
