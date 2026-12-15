import { Link, NavLink, Outlet, useLocation } from 'react-router'

import { SkipLink } from '@/app/layouts/skip-link'
import { AppLogo } from '@/components/shared/app-logo'
import { SignOutButton } from '@/features/auth/sign-out-button'
import { SwitchCompanyLink } from '@/features/auth/switch-company-link'
import { cn } from '@/lib/utils'

const NEW_TICKET = '/portal/tickets/new'

export function PortalLayout() {
  const { pathname } = useLocation()
  const items = [
    // Talep ayrıntısında da seçili kalır; "Yeni talep"te kalmaz.
    {
      to: '/portal/tickets',
      label: 'Destek Taleplerim',
      end: pathname === NEW_TICKET,
    },
    { to: NEW_TICKET, label: 'Yeni talep' },
    { to: '/portal/account', label: 'Hesabım' },
  ]

  return (
    <div className="min-h-svh">
      <SkipLink />
      <header className="border-b">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 px-4">
          <div className="flex h-14 items-center">
            <Link to="/portal" className="rounded-md">
              <AppLogo />
            </Link>
          </div>
          <nav
            aria-label="Portal menüsü"
            className="order-last flex w-full gap-4 sm:order-none sm:w-auto"
          >
            {items.map(({ to, label, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  cn(
                    'flex h-11 items-center border-b-2 text-sm font-medium whitespace-nowrap transition-colors sm:h-14',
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
          <div className="flex items-center gap-1">
            <SwitchCompanyLink compact />
            <SignOutButton type="customer" compact />
          </div>
        </div>
      </header>
      <main id="content" tabIndex={-1} className="mx-auto max-w-3xl p-4 sm:p-6">
        <Outlet />
      </main>
    </div>
  )
}
