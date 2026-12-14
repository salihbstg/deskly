import { Outlet } from 'react-router'

import { AppLogo } from '@/components/shared/app-logo'
import { SignOutButton } from '@/features/auth/sign-out-button'

/** Misafir tek bir talebi görür; bu yüzden navigasyon yoktur. */
export function GuestLayout() {
  return (
    <div className="min-h-svh">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <AppLogo />
          <SignOutButton type="guest" compact />
        </div>
      </header>
      <main className="mx-auto max-w-3xl p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  )
}
