import { Link, NavLink } from 'react-router'

import { SkipLink } from '@/app/layouts/skip-link'
import { AppLogo } from '@/components/shared/app-logo'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const linkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'items-center rounded-md px-3 text-sm font-medium transition-colors hover:bg-accent',
    isActive ? 'text-foreground' : 'text-muted-foreground',
  )

export function PublicHeader() {
  return (
    <header className="border-b bg-background">
      <SkipLink />
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4">
        <Link to="/" className="rounded-md">
          <AppLogo className="text-lg" />
        </Link>
        <nav aria-label="Site menüsü" className="flex items-center gap-1">
          {/* Dar ekranda anasayfaya logo götürür. */}
          <NavLink
            to="/"
            end
            className={(state) => cn(linkClass(state), 'hidden h-9 sm:flex')}
          >
            Anasayfa
          </NavLink>
          <NavLink
            to="/login"
            className={(state) => cn(linkClass(state), 'flex h-9')}
          >
            Giriş yap
          </NavLink>
          <Button asChild size="sm">
            <NavLink to="/register">Şirket oluştur</NavLink>
          </Button>
        </nav>
      </div>
    </header>
  )
}
