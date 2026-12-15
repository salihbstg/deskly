import { SESSION_TYPES, type SessionType } from './types'

export interface TokenClaims {
  sub: string
  /** Yalnızca hesap token'ında yoktur. */
  companyId?: string
  type: SessionType
  /** Saniye. */
  exp: number
  /** Sunucudaki oturum. */
  sid?: string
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
    const { sub, companyId, type, exp, sid } = value as Partial<TokenClaims>
    const sessionType = SESSION_TYPES.find((item) => item === type)
    return typeof sub === 'string' &&
      typeof exp === 'number' &&
      sessionType &&
      (sessionType === 'account' || typeof companyId === 'string')
      ? {
          sub,
          ...(typeof companyId === 'string' && { companyId }),
          type: sessionType,
          exp,
          ...(typeof sid === 'string' && { sid }),
        }
      : null
  } catch {
    return null
  }
}
