import { useEffect } from 'react'
import { useNavigate, useParams } from 'react-router'

import { LoadingState } from '@/components/shared/loading-state'

import { decodeToken } from '../jwt'
import { rememberReturnTo } from '../return-to'
import { sessionStore } from '../session-store'
import { signInPath } from '../sign-in-path'
import type { SessionType } from '../types'

const claimsOf = (type: SessionType) => {
  const token = sessionStore.peek(type)
  return token ? decodeToken(token) : null
}

/**
 * Bildirim e-postalarındaki /c/:companyId/tickets/:ticketId adresi. Yalnızca
 * yönlendirir; erişimi portal guard'ı ve backend denetler.
 *
 * Müşteri oturumu aynı şirketinse müşteri portalına; misafir oturumu yalnızca
 * tam olarak bu talebe aitse misafir görünümüne; aksi halde müşteri girişine
 * gider (backend bu bağlantıyı yalnızca müşterilere gönderir).
 */
export function TicketLinkPage() {
  const { companyId = '', ticketId = '' } = useParams()
  const navigate = useNavigate()

  useEffect(() => {
    const portalPath = `/portal/tickets/${encodeURIComponent(ticketId)}`
    const guest = claimsOf('guest')
    let target: string
    if (claimsOf('customer')?.companyId === companyId) {
      target = portalPath
    } else if (guest?.companyId === companyId && guest.sub === ticketId) {
      target = '/guest/ticket'
    } else {
      rememberReturnTo('customer', portalPath)
      target = signInPath('customer', companyId)
    }
    void navigate(target, { replace: true })
  }, [companyId, ticketId, navigate])

  return <LoadingState label="Yönlendiriliyor…" />
}
