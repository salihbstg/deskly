import { useNavigate } from 'react-router'

import { createSession } from '../api'
import { LinkConfirm } from '../link-confirm'
import { consumeReturnTo } from '../return-to'
import { sessionStore } from '../session-store'
import { useFragmentParams } from '../use-fragment-params'

export function TicketAccessPage() {
  const token = useFragmentParams().get('token')
  const navigate = useNavigate()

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
