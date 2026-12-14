import { SESSION_TYPES, type SessionType } from './types'

export interface TokenClaims {
  sub: string
  companyId: string
  type: SessionType
  /** Saniye. */
  exp: number
}

/**
 * Yalnızca okur; imzayı sunucu doğrular. Sonuç yetki için değil, süre kontrolü
 * ve oturumu ayırt etmek içindir.
 */
export function decodeToken(token: string): TokenClaims | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const value: unknown = JSON.parse(
      atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')),
    )
    if (typeof value !== 'object' || value === null) return null
    const { sub, companyId, type, exp } = value as Partial<TokenClaims>
    const sessionType = SESSION_TYPES.find((item) => item === type)
    return typeof sub === 'string' &&
      typeof companyId === 'string' &&
      typeof exp === 'number' &&
      sessionType
      ? { sub, companyId, type: sessionType, exp }
      : null
  } catch {
    return null
  }
}
