import { decodeToken } from './jwt'
import { SESSION_TYPES, type SessionType } from './types'

export const tokenKey = (type: SessionType) => `deskly.token.${type}`
/** Giriş sayfasına yönlendirebilmek için son şirket; gizli bilgi değildir. */
const companyKey = (type: SessionType) => `deskly.company.${type}`

/** Misafir erişiminin neden sonlandığı; gizli bilgi değildir. */
const guestEndKey = 'deskly.ended.guest'
export type GuestEndReason = 'closed' | 'revoked'

/**
 * Misafirin gönderemediği metin. Yalnızca bellektedir: erişim bitip ekran
 * değişince kaybolmasın diye tutulur.
 */
let guestDraft = ''

type Listener = (type: SessionType) => void

const listeners = new Set<Listener>()
const notify: Listener = (type) => listeners.forEach((listen) => listen(type))

/** Depolama kapalıysa (ör. tarayıcı ayarı) oturum yok sayılır. */
function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const isUsable = (type: SessionType, token: string) => {
  const claims = decodeToken(token)
  return claims?.type === type && claims.exp * 1000 > Date.now()
}

function clear(type: SessionType) {
  if (read(tokenKey(type)) === null) return
  localStorage.removeItem(tokenKey(type))
  notify(type)
}

/** Bu sekmede bilinçli çıkış yapılan türler. */
const signedOut = new Set<SessionType>()

/** Token'lar loglanmaz ve bu modül dışında localStorage'dan okunmaz. */
export const sessionStore = {
  clear,

  /** Kullanıcının isteğiyle çıkış; guard bunun için dönüş yolu kaydetmez. */
  signOut(type: SessionType) {
    signedOut.add(type)
    if (type === 'guest') {
      localStorage.removeItem(guestEndKey)
      guestDraft = ''
    }
    clear(type)
  },

  isSignedOut: (type: SessionType) => signedOut.has(type),

  /** Geçerli token; depoyu değiştirmez, render içinde güvenlidir. */
  peek(type: SessionType) {
    const token = read(tokenKey(type))
    return token && isUsable(type, token) ? token : null
  },

  /** İstekte kullanılacak token; süresi dolmuş veya bozuk olan silinir. */
  getToken(type: SessionType) {
    const token = read(tokenKey(type))
    if (!token) return null
    if (isUsable(type, token)) return token
    clear(type)
    return null
  },

  set(type: SessionType, token: string) {
    const claims = decodeToken(token)
    if (!claims || !isUsable(type, token)) {
      throw new Error(
        'Oturum açılamadı. Cihazınızın saatini kontrol edip yeni bağlantı isteyin.',
      )
    }
    signedOut.delete(type)
    if (type === 'guest') {
      localStorage.removeItem(guestEndKey)
      guestDraft = ''
    }
    localStorage.setItem(companyKey(type), claims.companyId)
    localStorage.setItem(tokenKey(type), token)
    notify(type)
  },

  /**
   * Yalnızca depodaki token hâlâ verilen token ise siler. Eski bir isteğin
   * 401 yanıtı yeni açılmış oturumu kapatamaz.
   */
  clearIfCurrent(type: SessionType, token: string, ended?: GuestEndReason) {
    if (read(tokenKey(type)) !== token) return
    // Dinleyiciler uyarılmadan önce yazılır.
    if (ended) localStorage.setItem(guestEndKey, ended)
    clear(type)
  },

  guestEndReason: () => read(guestEndKey) as GuestEndReason | null,

  keepGuestDraft(text: string) {
    guestDraft = text
  },
  guestDraft: () => guestDraft,

  lastCompanyId: (type: SessionType) => read(companyKey(type)),

  /** Oturum açılmadan da (ör. kayıt sonrası) giriş sayfası bulunabilsin. */
  rememberCompany(type: SessionType, companyId: string) {
    try {
      localStorage.setItem(companyKey(type), companyId)
    } catch {
      // Yalnızca kolaylık bilgisidir.
    }
  },

  /** Bu sekmedeki ve diğer sekmelerdeki değişiklikleri bildirir. */
  subscribe(listener: Listener) {
    listeners.add(listener)
    const onStorage = (event: StorageEvent) => {
      for (const type of SESSION_TYPES) {
        // key === null: depo tümüyle temizlendi.
        if (event.key === null || event.key === tokenKey(type)) listener(type)
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      listeners.delete(listener)
      window.removeEventListener('storage', onStorage)
    }
  },
}
