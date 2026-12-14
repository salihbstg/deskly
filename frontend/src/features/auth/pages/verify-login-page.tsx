import { useNavigate } from 'react-router'

import { createSession } from '../api'
import { LinkConfirm } from '../link-confirm'
import { consumeReturnTo } from '../return-to'
import { sessionStore } from '../session-store'
import { useFragmentParams } from '../use-fragment-params'

export function VerifyLoginPage() {
  const params = useFragmentParams()
  const navigate = useNavigate()
  const type = params.get('type')
  const account = type === 'staff' || type === 'customer' ? type : null
  const token = account ? params.get('token') : null

  return (
    <LinkConfirm
      key={token}
      title="Giriş doğrulama"
      description="Oturum açmak için aşağıdaki düğmeye basın."
      actionLabel="Giriş yap"
      token={token}
      action={async (value) => {
        const { accessToken } = await createSession(account!, value)
        sessionStore.set(account!, accessToken)
      }}
      onDone={() =>
        void navigate(consumeReturnTo(account!), { replace: true })
      }
    />
  )
}
