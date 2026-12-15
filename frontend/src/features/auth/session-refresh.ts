import { api } from '@/lib/api/api'
import { ApiError } from '@/lib/api/api-error'

import { decodeToken, type TokenClaims } from './jwt'
import { sessionStore } from './session-store'
import type { SessionResponse, SessionType } from './types'

/** Refresh çerezini kullanan veya yazan isteklerin ayarları. */
export const SESSION_REQUEST = {
  headers: { 'X-Deskly-CSRF': '1' },
  credentials: 'include' as const,
}

/** Süresi bu kadar içinde dolacak token istekten önce yenilenir. */
const EXPIRY_MARGIN_MS = 30_000

const pending = new Map<string, Promise<string | null>>()

/** Sekmeler aynı çerezi sırayla kullansın; desteklenmiyorsa doğrudan çalışır. */
function exclusively<T>(name: string, run: () => Promise<T>): Promise<T> {
  return 'locks' in navigator
    ? (navigator.locks.request(name, run) as Promise<T>)
    : run()
}

/** Hesap oturumundan, seçili üyelik için access token. */
async function contextToken(type: SessionType, companyId: string) {
  const account = await requestToken('account')
  if (!account) {
    throw new ApiError({
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Oturum açmanız gerekiyor.',
    })
  }
  return api.post<SessionResponse>(
    '/auth/context',
    { type, companyId },
    { headers: { Authorization: `Bearer ${account}` } },
  )
}

async function refresh(type: SessionType, ticketId?: string) {
  const hint = sessionStore.hint(type)
  const generation = sessionStore.generation(type)
  const companyId = sessionStore.contextCompany(type)
  const member = type === 'staff' || type === 'customer'
  // Bağlamı olmayan (eski) üyelik izi yenilenemez.
  if (member && !companyId) {
    if (hint !== null) sessionStore.end(type, hint)
    return null
  }
  try {
    const { accessToken } = companyId
      ? await contextToken(type, companyId)
      : await api.post<SessionResponse>(
          '/auth/refresh',
          { type, ticketId },
          SESSION_REQUEST,
        )
    // Beklerken çıkış yapıldıysa yanıt yok sayılır.
    if (sessionStore.generation(type) !== generation) return null
    sessionStore.set(type, accessToken)
    return accessToken
  } catch (error) {
    // Ağ, 429 veya sunucu hatası oturumun bittiğini göstermez.
    // Bağlamda 403 (süre doldu) ve 404 (üyelik kalktı) da sonlandırır.
    const ends =
      error instanceof ApiError &&
      (error.status === 401 ||
        (companyId !== null && [403, 404].includes(error.status)))
    if (!ends) throw error
    // Yalnızca yenilenmek istenen oturum kapatılır. UNAUTHORIZED süresi dolan
    // oturumu da kapsadığı için misafire yalnızca kapanma nedeni söylenir.
    if (
      hint !== null &&
      (!ticketId || sessionStore.subject(type) === ticketId)
    ) {
      sessionStore.end(
        type,
        hint,
        type === 'guest' && error.code === 'TICKET_CLOSED'
          ? 'closed'
          : undefined,
      )
    }
    return null
  }
}

/**
 * Refresh çereziyle yeni access token alır. Sunucuda oturum yoksa null döner;
 * geçici hatada fırlatır. Aynı anda tek istek gider. Misafirde hangi talep
 * olduğu verilmelidir: çerezi ticket başınadır.
 */
export function refreshSession(
  type: SessionType,
  ticketId = type === 'guest'
    ? (sessionStore.subject(type) ?? undefined)
    : undefined,
): Promise<string | null> {
  if (type === 'guest' && !ticketId) return Promise.resolve(null)
  const key = `deskly.refresh.${type}.${ticketId ?? ''}`
  let request = pending.get(key)
  if (!request) {
    request = exclusively(`deskly.refresh.${type}`, () =>
      refresh(type, ticketId),
    ).finally(() => pending.delete(key))
    pending.set(key, request)
  }
  return request
}

/** İstekte kullanılacak token; gerekirse önce yenilenir. */
export async function requestToken(type: SessionType) {
  const token = sessionStore.peek(type)
  const claims = token ? decodeToken(token) : null
  if (claims && claims.exp * 1000 - Date.now() > EXPIRY_MARGIN_MS) return token
  if (sessionStore.hint(type) === null) return null
  try {
    return await refreshSession(type)
  } catch (error) {
    // Henüz geçerli token varken geçici hata isteği engellemez.
    if (claims && claims.exp * 1000 > Date.now()) return token
    throw error
  }
}

/**
 * Sunucu `expired` token'ının süresinin dolduğunu söyledi. Yalnızca aynı
 * kullanıcının yeni token'ı döner: istek başka hesapla tekrarlanmaz.
 */
export async function renewToken(type: SessionType, expired: string) {
  const before = decodeToken(expired)
  if (!before) return null
  let next = sessionStore.peek(type)
  if (!next || next === expired) {
    if (sessionStore.hint(type) === null) return null
    next = await refreshSession(type)
  }
  const after = next ? decodeToken(next) : null
  return after?.sub === before.sub && after.companyId === before.companyId
    ? next
    : null
}

/**
 * Açık oturumun kimliği; bellekte token yoksa sessizce yenilemeyi dener.
 * Misafirde `ticketId` verilirse o talebin oturumu aranır.
 */
export async function ensureSession(
  type: SessionType,
  ticketId?: string,
): Promise<TokenClaims | null> {
  const token = sessionStore.peek(type)
  const claims = token ? decodeToken(token) : null
  if (claims && (!ticketId || claims.sub === ticketId)) return claims
  if (!ticketId && sessionStore.hint(type) === null) return null
  try {
    const next = await refreshSession(type, ticketId)
    return next ? decodeToken(next) : null
  } catch {
    // Sunucuya ulaşılamadı: bilinen oturum varsayılır, guard tekrar denetir.
    const sub = sessionStore.subject(type)
    const companyId = sessionStore.lastCompanyId(type)
    const known = type === 'account' || companyId !== null
    return sub && known && (!ticketId || sub === ticketId)
      ? { sub, ...(companyId && { companyId }), type, exp: 0 }
      : null
  }
}

/**
 * Sunucudaki oturumu kapatır, sonra yerel oturumu siler. Sunucuya
 * ulaşılamazsa fırlatır ve oturum açık kalır.
 */
export async function logout(type: SessionType): Promise<void> {
  // Hesaptan açılan panelden çıkış hesap oturumunu kapatır.
  if (type === 'staff' || type === 'customer') return logout('account')
  const ticketId =
    type === 'guest' ? (sessionStore.subject(type) ?? undefined) : undefined
  await api.post<void>('/auth/logout', { type, ticketId }, SESSION_REQUEST)
  sessionStore.signOut(type)
}
