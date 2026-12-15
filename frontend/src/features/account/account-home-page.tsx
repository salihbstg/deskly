import { Link } from 'react-router'

import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { useAccountPrincipal } from '@/features/auth/principal'
import { SessionList } from '@/features/auth/session-list'
import { SignOutButton } from '@/features/auth/sign-out-button'

export function AccountHomePage() {
  const { email } = useAccountPrincipal()

  return (
    <div className="space-y-6">
      <PageHeader title="Hesabım" />
      <p className="text-sm font-medium break-words">{email}</p>
      <p className="text-sm text-muted-foreground">
        Bu hesapla şirket açabilirsiniz. Panele ve destek taleplerinize şimdilik
        şirketinizin giriş sayfasından ulaşın.
      </p>
      <Button asChild variant="outline">
        <Link to="/register">Şirket oluştur</Link>
      </Button>
      <SessionList type="account" />
      <SignOutButton type="account" />
    </div>
  )
}
