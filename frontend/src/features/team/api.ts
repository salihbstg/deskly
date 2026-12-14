import { sessionClients } from '@/features/auth/clients'
import { sessionKey } from '@/features/auth/queries'
import type { StaffRole } from '@/features/auth/types'
import { getAllPages } from '@/lib/api/pagination'

export interface StaffUser {
  id: string
  email: string
  fullName: string
  role: StaffRole
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface NewUser {
  fullName: string
  email: string
  role: StaffRole
}

const client = sessionClients.staff
const path = (id: string) => `/users/${encodeURIComponent(id)}`

/** Yalnızca Founder. */
export const usersQuery = () => ({
  queryKey: [...sessionKey('staff'), 'users'],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    getAllPages<StaffUser>(client, '/users', signal),
})

export const createUser = (body: NewUser) => client.post('/users', body)
export const updateUser = (
  id: string,
  body: { fullName?: string; email?: string },
) => client.patch(path(id), body)
export const changeRole = (id: string, role: StaffRole) =>
  client.patch(`${path(id)}/role`, { role })
export const deactivateUser = (id: string) => client.delete(path(id))
export const activateUser = (id: string) => client.post(`${path(id)}/activate`)
