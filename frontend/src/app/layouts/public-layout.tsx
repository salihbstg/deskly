import { Outlet } from 'react-router'

import { AppLogo } from '@/components/shared/app-logo'

export function PublicLayout() {
  return (
    <div className="flex min-h-svh flex-col items-center gap-6 bg-muted px-4 py-10 sm:justify-center">
      <AppLogo className="text-lg" />
      <main className="w-full max-w-md rounded-xl border bg-card p-6 shadow-xs">
        <Outlet />
      </main>
    </div>
  )
}
