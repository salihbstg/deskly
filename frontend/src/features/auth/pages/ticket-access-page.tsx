import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'

import { LoadingState } from '@/components/shared/loading-state'

import { createSession } from '../api'
import { LinkConfirm } from '../link-confirm'
import { consumeReturnTo } from '../return-to'
import { ensureSession } from '../session-refresh'
import { sessionStore } from '../session-store'
import { useFragmentParams } from '../use-fragment-params'
import { useSession } from '../use-session'

export function TicketAccessPage() {
  const params = useFragmentParams()
  const token = params.get('token')
  const ticket = params.get('ticket')
  const navigate = useNavigate()
  // Yalnızca sayfaya gelindiğinde var olan oturum denetlenir; bu sayfada
  // açılan oturum sayılmaz.
  const [checking, setChecking] = useState(ticket !== null)

  if (checking && ticket) {
    return <OpenExistingSession ticketId={ticket} onUnusable={setChecking} />
  }

  return (
    <LinkConfirm
      key={token}
      title="Talep erişimi"
      description="Destek talebinizi görüntülemek için aşağıdaki düğmeye basın."
      actionLabel="Talebi aç"
      token={token}
      action={async (value) => {
        const { accessToken } = await createSession('guest', value)
        sessionStore.set('guest', accessToken)
      }}
      onDone={() =>
        void navigate(consumeReturnTo('guest'), { replace: true })
      }
    />
  )
}

/**
 * Bu talebin oturumu sunucuda hâlâ geçerliyse bağlantı tüketilmeden talep
 * açılır; değilse onay düğmesi gösterilir.
 */
function OpenExistingSession({
  ticketId,
  onUnusable,
}: {
  ticketId: string
  onUnusable: (checking: false) => void
}) {
  const [found, setFound] = useState(false)

  useEffect(() => {
    let active = true
    void ensureSession('guest', ticketId).then((claims) => {
      if (!active) return
      if (claims?.sub === ticketId) setFound(true)
      else onUnusable(false)
    })
    return () => {
      active = false
    }
  }, [ticketId, onUnusable])

  return found ? (
    <VerifyExistingSession onUnusable={onUnusable} />
  ) : (
    <LoadingState label="Oturum doğrulanıyor…" />
  )
}

function VerifyExistingSession({
  onUnusable,
}: {
  onUnusable: (checking: false) => void
}) {
  const { status } = useSession('guest')
  const navigate = useNavigate()

  useEffect(() => {
    if (status === 'authenticated') {
      void navigate('/guest/ticket', { replace: true })
    } else if (status !== 'loading') {
      onUnusable(false)
    }
  }, [status, navigate, onUnusable])

  return <LoadingState label="Oturum doğrulanıyor…" />
}
