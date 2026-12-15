import { useEffect, useEffectEvent } from 'react'
import { useNavigate, useParams } from 'react-router'

import { LoadingState } from '@/components/shared/loading-state'
import { ApiError } from '@/lib/api/api-error'

import { enterContext } from '../api'
import {
  forgetReturnTo,
  rememberReturnTo,
  ticketLinkPath,
  ticketPath,
  type TicketTarget,
} from '../return-to'
import { ensureSession } from '../session-refresh'
import { signInPath } from '../sign-in-path'

/**
 * Personel veya müşteri bildirimindeki talebe götürür. Sırayla: aynı şirketin
 * açık oturumu, hesap oturumundan açılan bağlam, merkezi giriş. Giriş ve üyelik
 * onayı bu adrese (hesap dönüş yolu) geri döner.
 */
async function openTicket(
  target: TicketTarget,
  otherSession?: () => Promise<string | null>,
) {
  const { type, companyId } = target
  if ((await ensureSession(type))?.companyId === companyId) {
    return ticketPath(target)
  }
  const other = await otherSession?.()
  if (other) return other
  if (await ensureSession('account')) {
    try {
      await enterContext(type, companyId)
      forgetReturnTo('account')
      return ticketPath(target)
    } catch (error) {
      const status = error instanceof ApiError ? error.status : null
      if (status !== 401) {
        rememberReturnTo('account', ticketLinkPath(target))
        // 403: hassas süre doldu. Diğerlerini şirket seçimi açıklar (üyelik
        // onayı bekliyor, bu hesapta yok veya geçici hata).
        return status === 403 ? '/login' : '/select?choose=1'
      }
    }
  }
  rememberReturnTo('account', ticketLinkPath(target))
  // E-posta bağlantısıyla giriş de aynı talebe döner.
  rememberReturnTo(type, ticketPath(target))
  return signInPath(type, companyId)
}

/**
 * Bildirim e-postalarındaki /c/:companyId/tickets/:ticketId adresi. Yalnızca
 * yönlendirir; erişimi portal guard'ı ve backend denetler.
 *
 * Misafir oturumu yalnızca tam olarak bu talebe aitse misafir görünümüne
 * gider (backend bu bağlantıyı yalnızca müşterilere gönderir).
 */
export function TicketLinkPage() {
  return useTicketRedirect((companyId, ticketId) =>
    openTicket({ type: 'customer', companyId, ticketId }, async () => {
      const guest = await ensureSession('guest', ticketId)
      return guest?.companyId === companyId && guest.sub === ticketId
        ? '/guest/ticket'
        : null
    }),
  )
}

/** Personel bildirimlerindeki /c/:companyId/staff/tickets/:ticketId adresi. */
export function StaffTicketLinkPage() {
  return useTicketRedirect((companyId, ticketId) =>
    openTicket({ type: 'staff', companyId, ticketId }),
  )
}

/**
 * Misafir bildirimlerindeki /c/:companyId/guest/tickets/:ticketId adresi.
 * Yalnızca tam bu talebin misafir oturumu talebi açar; aksi halde erişim
 * bağlantısı isteme sayfasına gider.
 */
export function GuestTicketLinkPage() {
  return useTicketRedirect(async (companyId, ticketId) => {
    const guest = await ensureSession('guest', ticketId)
    return guest?.companyId === companyId && guest.sub === ticketId
      ? '/guest/ticket'
      : signInPath('guest', companyId)
  })
}

/** `resolve` yalnızca adres değişince çalışır. */
function useTicketRedirect(
  resolve: (companyId: string, ticketId: string) => Promise<string>,
) {
  const { companyId = '', ticketId = '' } = useParams()
  const navigate = useNavigate()
  const resolveOnce = useEffectEvent(resolve)

  useEffect(() => {
    let active = true
    void resolveOnce(companyId, ticketId).then((target) => {
      if (active) void navigate(target, { replace: true })
    })
    return () => {
      active = false
    }
  }, [companyId, ticketId, navigate])

  return <LoadingState label="Yönlendiriliyor…" />
}
