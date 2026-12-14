import { NavLink, Outlet } from 'react-router'

import { SkipLink } from '@/app/layouts/skip-link'
import { AppLogo } from '@/components/shared/app-logo'
import { SignOutButton } from '@/features/auth/sign-out-button'
import { cn } from '@/lib/utils'

const NAV_ITEMS = [
  { to: '/portal', label: 'Ana sayfa', end: true },
  { to: '/portal/tickets', label: 'Taleplerim', end: true },
  { to: '/portal/tickets/new', label: 'Yeni talep' },
]

export function PortalLayout() {
  return (
    <div className="min-h-svh">
      <SkipLink />
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 px-4">
          <div className="flex h-14 items-center">
            <AppLogo />
          </div>
          <nav aria-label="Portal menüsü" className="order-last flex w-full gap-4 sm:order-none sm:w-auto">
            {NAV_ITEMS.map(({ to, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    'flex h-11 items-center border-b-2 text-sm font-medium transition-colors sm:h-14',
                    isActive
                      ? 'border-primary text-foreground'
                      : 'border-transparent text-muted-foreground hover:text-foreground',
                  )
                }
              >
                {label}
              </NavLink>
            ))}
          </nav>
          <SignOutButton type="customer" compact />
        </div>
      </header>
      <main id="content" tabIndex={-1} className="mx-auto max-w-3xl p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  )
}
