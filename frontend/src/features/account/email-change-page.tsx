import { useState } from 'react'
import { Link } from 'react-router'

import { confirmAccountEmailChange } from '@/features/auth/api'
import { LinkConfirm } from '@/features/auth/link-confirm'
import { sessionStore } from '@/features/auth/session-store'
import { useFragmentParams } from '@/features/auth/use-fragment-params'

/** Hesabın yeni adresini doğrular; tüm oturumlar kapanır. */
export function AccountEmailChangePage() {
  const token = useFragmentParams().get('token')
  const [detached, setDetached] = useState<string[]>([])

  const confirm = async (value: string) => {
    const result = await confirmAccountEmailChange(value)
    setDetached(result.detachedCompanies)
    sessionStore.signOut('account')
  }

  return (
    <LinkConfirm
      key={token}
      title="Hesap e-postası"
      description="Yeni adresinizi onaylamak için aşağıdaki düğmeye basın."
      actionLabel="Yeni adresi doğrula"
      token={token}
      action={confirm}
      success={
        <div className="space-y-3">
          <p>E-posta adresiniz değiştirildi. Yeni adresinizle giriş yapın.</p>
          {detached.length > 0 && (
            <p>
              Şu şirketlerde adres engelli olduğu için üyeliğiniz hesabınızdan
              ayrıldı; oradaki kayıt değişmedi: {detached.join(', ')}
            </p>
          )}
          <Link to="/login" className="text-primary underline">
            Giriş yap
          </Link>
        </div>
      }
    />
  )
}
