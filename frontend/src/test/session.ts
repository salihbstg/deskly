import { http, HttpResponse } from 'msw'

import { sessionStore } from '@/features/auth/session-store'
import type {
  PrincipalMap,
  SessionType,
  StaffRole,
} from '@/features/auth/types'

import { server } from './server'

export const COMPANY_ID = '11111111-1111-4111-8111-111111111111'

const encode = (value: object) =>
  btoa(JSON.stringify(value))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

/** İmzasız test token'ı; istemci imzayı doğrulamaz. */
export function makeToken(
  type: SessionType,
  { sub = 'u1', exp = Math.floor(Date.now() / 1000) + 3600 } = {},
) {
  // Hesap token'ı şirket taşımaz.
  const companyId = type === 'account' ? undefined : COMPANY_ID
  const claims = { sub, sid: sub, companyId, type, exp }
  return `${encode({ alg: 'HS256' })}.${encode(claims)}.imza`
}

export const signIn = (type: SessionType, token = makeToken(type)) => {
  sessionStore.set(type, token)
  return token
}

const company = { companyId: COMPANY_ID, companyName: 'Acme' }
const person = { email: 'ada@ornek.com', fullName: 'Ada Lovelace' }

export const principals = {
  staff: (role: StaffRole = 'FOUNDER'): PrincipalMap['staff'] => ({
    type: 'STAFF',
    userId: 'u1',
    role,
    ...company,
    ...person,
  }),
  customer: (): PrincipalMap['customer'] => ({
    type: 'CUSTOMER',
    customerId: 'm1',
    ...company,
    ...person,
  }),
  guest: (): PrincipalMap['guest'] => ({
    type: 'GUEST',
    ticketId: 't1',
    ...company,
  }),
  account: (): PrincipalMap['account'] => ({
    type: 'ACCOUNT',
    accountId: 'u1',
    email: person.email,
  }),
}

export const apiError = (
  status: number,
  code: string,
  extra: Record<string, unknown> = {},
) =>
  HttpResponse.json(
    {
      success: false,
      statusCode: status,
      code,
      message: `mesaj ${code}`,
      timestamp: '2026-12-13T10:00:00.000Z',
      path: '/me',
      requestId: 'req-1',
      ...extra,
    },
    { status },
  )

/**
 * Sayfa yenilenmiş gibi: bellekte token yok, izlerden hesap oturumu ve ondan
 * seçilen üyelik geri alınır.
 */
export function reloadedMember(
  type: 'staff' | 'customer',
  context: () => Response = () =>
    HttpResponse.json({ accessToken: makeToken(type), tokenType: 'Bearer' }),
) {
  localStorage.setItem('deskly.session.account', 'u1:u1')
  localStorage.setItem(`deskly.session.${type}`, 'u1:u1')
  localStorage.setItem(`deskly.context.${type}`, COMPANY_ID)
  server.use(
    http.post('*/api/auth/refresh', () =>
      HttpResponse.json({
        accessToken: makeToken('account'),
        tokenType: 'Bearer',
      }),
    ),
    http.post('*/api/auth/context', context),
  )
}

/** GET /me yanıtını ayarlar; gelen Authorization başlıklarını toplar. */
export function mockMe(respond: () => Response) {
  const authorizations: (string | null)[] = []
  server.use(
    http.get('*/api/me', ({ request }) => {
      authorizations.push(request.headers.get('Authorization'))
      return respond()
    }),
  )
  return authorizations
}
