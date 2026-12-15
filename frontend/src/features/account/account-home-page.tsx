import { Link } from 'react-router'

import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { useAccountPrincipal } from '@/features/auth/principal'
import { SessionList } from '@/features/auth/session-list'
import { SignOutButton } from '@/features/auth/sign-out-button'

import { EmailChangeForm } from './email-change-form'

export function AccountHomePage() {
  const { email } = useAccountPrincipal()

  return (
    <div className="space-y-6">
      <PageHeader title="Hesabım" />
      <p className="text-sm font-medium break-words">{email}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/select?choose=1">Şirketlerim</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/register">Şirket oluştur</Link>
        </Button>
      </div>
      <EmailChangeForm />
      <SessionList type="account" />
      <SignOutButton type="account" />
    </div>
  )
}
