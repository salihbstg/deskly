import { useEffect, useEffectEvent } from 'react'
import { useNavigate, useParams } from 'react-router'

import { LoadingState } from '@/components/shared/loading-state'

import { rememberReturnTo } from '../return-to'
import { ensureSession } from '../session-refresh'
import { signInPath } from '../sign-in-path'

/**
 * Bildirim e-postalarındaki /c/:companyId/tickets/:ticketId adresi. Yalnızca
 * yönlendirir; erişimi portal guard'ı ve backend denetler.
 *
 * Müşteri oturumu aynı şirketinse müşteri portalına; misafir oturumu yalnızca
 * tam olarak bu talebe aitse misafir görünümüne; aksi halde müşteri girişine
 * gider (backend bu bağlantıyı yalnızca müşterilere gönderir).
 */
export function TicketLinkPage() {
  return useTicketRedirect(async (companyId, ticketId) => {
    const portalPath = `/portal/tickets/${encodeURIComponent(ticketId)}`
    if ((await ensureSession('customer'))?.companyId === companyId) {
      return portalPath
    }
    const guest = await ensureSession('guest', ticketId)
    if (guest?.companyId === companyId && guest.sub === ticketId) {
      return '/guest/ticket'
    }
    rememberReturnTo('customer', portalPath)
    return signInPath('customer', companyId)
  })
}

/**
 * Personel bildirimlerindeki /c/:companyId/staff/tickets/:ticketId adresi.
 * Aynı şirketin personel oturumu talebi açar; yoksa personel girişine gider.
 */
export function StaffTicketLinkPage() {
  return useTicketRedirect(async (companyId, ticketId) => {
    const ticketPath = `/app/tickets/${encodeURIComponent(ticketId)}`
    if ((await ensureSession('staff'))?.companyId === companyId) {
      return ticketPath
    }
    rememberReturnTo('staff', ticketPath)
    return signInPath('staff', companyId)
  })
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
