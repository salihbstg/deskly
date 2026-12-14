import { Outlet } from 'react-router'

import { PublicHeader } from '@/app/layouts/public-header'

export function PublicLayout() {
  return (
    <div className="flex min-h-svh flex-col bg-muted">
      <PublicHeader />
      <div className="flex flex-1 flex-col items-center px-4 py-10 sm:justify-center">
        <main
          id="content"
          tabIndex={-1}
          className="w-full max-w-md rounded-xl border bg-card p-6 shadow-xs"
        >
          <Outlet />
        </main>
      </div>
    </div>
  )
}
