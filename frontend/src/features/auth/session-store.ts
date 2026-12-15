import { decodeToken, type TokenClaims } from './jwt'
import { SESSION_TYPES, type SessionType } from './types'

/**
 * Oturumun izi: "{oturum}:{özne}". Gizli değildir; sayfa yenilenince sessiz
 * yenileme denenip denenmeyeceğini ve diğer sekmelerdeki değişikliği gösterir.
 */
export const hintKey = (type: SessionType) => `deskly.session.${type}`
/**
 * Personel veya müşteri oturumu hesaptan türediyse şirketi: yenileme çerezle
 * değil hesap oturumuyla yapılır.
 */
const contextKey = (type: SessionType) => `deskly.context.${type}`
const CONTEXT_TYPES = ['staff', 'customer'] as const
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

/** Access token yalnızca bellektedir; hiçbir depoya yazılmaz. */
const tokens = new Map<SessionType, string>()
/** Oturum kapandıkça artar: geciken bir yenileme oturumu geri açamaz. */
const generations: Record<SessionType, number> = {
  staff: 0,
  customer: 0,
  guest: 0,
  account: 0,
}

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

// Önceki sürüm access token'ı localStorage'da tutuyordu.
try {
  SESSION_TYPES.forEach((type) =>
    localStorage.removeItem(`deskly.token.${type}`),
  )
} catch {
  // Depolama yoksa silinecek bir şey de yoktur.
}

const hintOf = (claims: TokenClaims) =>
  `${claims.sid ?? claims.sub}:${claims.sub}`

/** Bellekteki token, başka sekme oturumu değiştirmediyse. */
function current(type: SessionType) {
  const token = tokens.get(type)
  const claims = token ? decodeToken(token) : null
  return token && claims && hintOf(claims) === read(hintKey(type))
    ? { token, claims }
    : null
}

/** Hesap oturumu kapanınca veya değişince ondan türeyen bağlamlar da düşer. */
function dropContexts(keepSid?: string) {
  for (const type of CONTEXT_TYPES) {
    if (read(contextKey(type)) === null) continue
    if (keepSid && read(hintKey(type))?.startsWith(`${keepSid}:`)) continue
    generations[type]++
    clear(type)
  }
}

function clear(type: SessionType) {
  if (type === 'account') dropContexts()
  localStorage.removeItem(contextKey(type))
  const known = tokens.delete(type)
  if (read(hintKey(type)) === null) {
    if (known) notify(type)
    return
  }
  generations[type]++
  localStorage.removeItem(hintKey(type))
  notify(type)
}

/** Bu sekmede bilinçli çıkış yapılan türler. */
const signedOut = new Set<SessionType>()

/** Token'lar loglanmaz ve bu modülün dışında saklanmaz. */
export const sessionStore = {
  clear,

  /** Kullanıcının isteğiyle çıkış; guard bunun için dönüş yolu kaydetmez. */
  signOut(type: SessionType) {
    signedOut.add(type)
    if (type === 'account') {
      CONTEXT_TYPES.filter((t) => read(contextKey(t)) !== null).forEach((t) =>
        signedOut.add(t),
      )
    }
    if (type === 'guest') {
      localStorage.removeItem(guestEndKey)
      guestDraft = ''
    }
    generations[type]++
    clear(type)
  },

  isSignedOut: (type: SessionType) => signedOut.has(type),

  /**
   * Bellekteki token; süresi dolmuş olabilir (yenilenir). Depoyu değiştirmez,
   * render içinde güvenlidir.
   */
  peek: (type: SessionType) => current(type)?.token ?? null,

  /** Bu tarayıcıda (belki henüz token alınmamış) bir oturum var mı? */
  hint: (type: SessionType) => read(hintKey(type)),

  /** İzdeki özne; misafirde ticket kimliği. */
  subject: (type: SessionType) => read(hintKey(type))?.split(':')[1] ?? null,

  generation: (type: SessionType) => generations[type],

  contextCompany: (type: SessionType) => read(contextKey(type)),

  set(type: SessionType, token: string, viaAccount = false) {
    const claims = decodeToken(token)
    if (claims?.type !== type || claims.exp * 1000 <= Date.now()) {
      throw new Error(
        'Oturum açılamadı. Cihazınızın saatini kontrol edip yeni bağlantı isteyin.',
      )
    }
    // Aynı oturumun token'ı zaten bellekte mi?
    const known =
      current(type) !== null && read(hintKey(type)) === hintOf(claims)
    signedOut.delete(type)
    if (type === 'guest') {
      localStorage.removeItem(guestEndKey)
      // Aynı talebin yenilenen token'ı yazılmış taslağı silmez.
      if (!known) guestDraft = ''
    }
    if (claims.companyId) {
      localStorage.setItem(companyKey(type), claims.companyId)
    }
    if (viaAccount && claims.companyId) {
      localStorage.setItem(contextKey(type), claims.companyId)
    } else {
      localStorage.removeItem(contextKey(type))
    }
    if (type === 'account') dropContexts(claims.sid)
    localStorage.setItem(hintKey(type), hintOf(claims))
    tokens.set(type, token)
    // Aynı oturumun yenilenmesi cache'i ve ekranı etkilemez.
    if (!known) notify(type)
  },

  /**
   * Yalnızca açık oturum hâlâ verilen token'ınki ise kapatır. Eski bir isteğin
   * 401 yanıtı yeni açılmış oturumu kapatamaz.
   */
  clearIfCurrent(type: SessionType, token: string, ended?: GuestEndReason) {
    const claims = decodeToken(token)
    if (claims) this.end(type, hintOf(claims), ended)
  },

  /** İz hâlâ verilen oturumsa kapatır. */
  end(type: SessionType, hint: string, ended?: GuestEndReason) {
    if (read(hintKey(type)) !== hint) return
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
        if (event.key === null || event.key === hintKey(type)) {
          if (!current(type)) tokens.delete(type)
          listener(type)
        }
      }
    }
    window.addEventListener('storage', onStorage)
    return () => {
      listeners.delete(listener)
      window.removeEventListener('storage', onStorage)
    }
  },
}
