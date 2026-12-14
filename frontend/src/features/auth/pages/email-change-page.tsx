import { confirmEmailChange } from '../api'
import { LinkConfirm } from '../link-confirm'
import { useFragmentParams } from '../use-fragment-params'

export function EmailChangePage() {
  const token = useFragmentParams().get('token')

  return (
    <LinkConfirm
      key={token}
      title="E-posta değişikliği"
      description="Yeni e-posta adresinizi onaylamak için aşağıdaki düğmeye basın."
      actionLabel="Yeni adresi doğrula"
      token={token}
      action={confirmEmailChange}
      success="E-posta adresiniz değiştirildi. Yeniden giriş yapmanız gerekebilir."
    />
  )
}
