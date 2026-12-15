import {
  Ban,
  CircleUser,
  LayoutDashboard,
  Menu,
  Settings,
  Tags,
  Ticket,
  Users,
  UsersRound,
} from 'lucide-react'
import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router'

import { SkipLink } from '@/app/layouts/skip-link'
import { AppLogo } from '@/components/shared/app-logo'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { useStaffPrincipal } from '@/features/auth/principal'
import { SignOutButton } from '@/features/auth/sign-out-button'
import { SwitchCompanyLink } from '@/features/auth/switch-company-link'
import { cn } from '@/lib/utils'

const NAV_ITEMS = [
  { to: '/app', label: 'Genel Bakış', icon: LayoutDashboard, end: true },
  { to: '/app/tickets', label: 'Talepler', icon: Ticket },
  { to: '/app/customers', label: 'Müşteriler', icon: Users },
  { to: '/app/blocked-emails', label: 'Engellenen adresler', icon: Ban },
  { to: '/app/team', label: 'Çalışanlar', icon: UsersRound, founderOnly: true },
  { to: '/app/categories', label: 'Kategoriler', icon: Tags, founderOnly: true },
  {
    to: '/app/settings',
    label: 'Şirket Ayarları',
    icon: Settings,
    founderOnly: true,
  },
  { to: '/app/account', label: 'Hesabım', icon: CircleUser },
]

function StaffNav({ onNavigate }: { onNavigate?: () => void }) {
  const { role, fullName, companyName } = useStaffPrincipal()
  const items = NAV_ITEMS.filter(
    (item) => !item.founderOnly || role === 'FOUNDER',
  )

  return (
    <>
      <nav aria-label="Ana menü" className="flex flex-col gap-1 p-3">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex min-h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )
            }
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-2 border-t p-3">
        <div className="px-3 text-sm">
          <p className="truncate font-medium">{fullName}</p>
          <p className="truncate text-muted-foreground">{companyName}</p>
        </div>
        <SwitchCompanyLink className="w-full justify-start" />
        <SignOutButton type="staff" className="w-full justify-start" />
      </div>
    </>
  )
}

export function StaffLayout() {
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="min-h-svh lg:grid lg:grid-cols-[16rem_1fr]">
      <SkipLink />
      <aside className="hidden border-r bg-muted/40 lg:block">
        <div className="sticky top-0">
          <div className="flex h-14 items-center border-b px-6">
            <Link to="/app" className="rounded-md">
              <AppLogo />
            </Link>
          </div>
          <StaffNav />
        </div>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b bg-background px-4 lg:hidden">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Menüyü aç">
                <Menu aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="gap-0"
              aria-describedby={undefined}
            >
              <div className="flex h-14 items-center border-b px-6">
                <SheetTitle>
                  <AppLogo />
                </SheetTitle>
              </div>
              <StaffNav onNavigate={() => setMenuOpen(false)} />
            </SheetContent>
          </Sheet>
          <AppLogo />
        </header>
        <main id="content" tabIndex={-1} className="w-full max-w-6xl p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
