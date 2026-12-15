import type { SessionType } from './types'

/** Her oturum türünün dönebileceği alan ve varsayılan sayfası. */
const AREAS: Record<
  SessionType,
  { root: string; home: string; also?: string[] }
> = {
  staff: { root: '/app', home: '/app' },
  customer: { root: '/portal', home: '/portal' },
  guest: { root: '/guest', home: '/guest/ticket' },
  // Girişten sonra şirket seçilir; şirket kaydı da hesap oturumu ister.
  account: {
    root: '/account',
    home: '/select',
    also: ['/register', '/select'],
  },
}

const key = (type: SessionType) => `deskly.returnTo.${type}`
const TTL_MS = 60 * 60_000
const LOCAL = 'http://app.invalid'

/** Yalnızca uygulama içi ve oturumun alanındaki yollar; aksi halde ana sayfa. */
export function safeReturnTo(value: unknown, type: SessionType): string {
  const { root, home, also } = AREAS[type]
  if (typeof value !== 'string' || !value.startsWith('/')) return home
  // URL ayrıştırması "//host", "/\host" ve "/../" hilelerini açığa çıkarır.
  const url = new URL(value, LOCAL)
  const inside =
    url.pathname === root ||
    url.pathname.startsWith(`${root}/`) ||
    also?.includes(url.pathname)
  return url.origin === LOCAL && inside ? url.pathname + url.search : home
}

/** E-posta bağlantısı yeni sekmede açıldığı için localStorage'da tutulur. */
export function rememberReturnTo(type: SessionType, path: string) {
  try {
    localStorage.setItem(key(type), JSON.stringify({ path, at: Date.now() }))
  } catch {
    // Kaydedilemezse giriş sonrası ana sayfaya gidilir.
  }
}

export const forgetReturnTo = (type: SessionType) =>
  localStorage.removeItem(key(type))

/** Kaydı bir kez kullanır. */
export function consumeReturnTo(type: SessionType): string {
  let path: unknown
  try {
    const saved = JSON.parse(localStorage.getItem(key(type)) ?? 'null') as {
      path?: unknown
      at?: unknown
    } | null
    forgetReturnTo(type)
    if (typeof saved?.at === 'number' && Date.now() - saved.at < TTL_MS) {
      path = saved.path
    }
  } catch {
    // Bozuk kayıt yok sayılır.
  }
  return safeReturnTo(path, type)
}
