import { Lock } from 'lucide-react'
import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { ErrorState } from '@/components/shared/error-state'
import { LoadingState } from '@/components/shared/loading-state'
import { Button } from '@/components/ui/button'
import { ApiError } from '@/lib/api/api-error'

import { PrincipalContext, useStaffPrincipal } from './principal'
import { rememberReturnTo } from './return-to'
import { sessionStore } from './session-store'
import { signInPath } from './sign-in-path'
import type { SessionType, StaffRole } from './types'
import { useSession } from './use-session'

// Nadir bir durum; ana pakete girmez.
const GuestAccessEnded = lazy(() => import('./guest-access-ended'))

/**
 * Arayüz koruması yalnızca kullanım kolaylığıdır; yetkiyi backend uygular.
 */
export function RequireSession({
  type,
  children,
}: {
  type: SessionType
  children: ReactNode
}) {
  const session = useSession(type)

  switch (session.status) {
    case 'anonymous': {
      // Sunucunun sonlandırdığı misafir erişimi yeni bağlantıya yönlendirilmez.
      const ended = type === 'guest' ? sessionStore.guestEndReason() : null
      return ended ? (
        <Suspense fallback={<LoadingState />}>
          <GuestAccessEnded reason={ended} />
        </Suspense>
      ) : (
        <SignInRedirect type={type} />
      )
    }
    case 'loading':
      return (
        <main className="p-6">
          <LoadingState label="Oturum doğrulanıyor…" />
        </main>
      )
    case 'error': {
      const error = session.error instanceof ApiError ? session.error : null
      return (
        <main className="p-6">
          <ErrorState
            message={error?.message ?? 'Oturum doğrulanamadı.'}
            requestId={error?.requestId ?? undefined}
            onRetry={session.retry}
          />
        </main>
      )
    }
    case 'authenticated':
      return (
        <PrincipalContext.Provider value={session.principal}>
          {children}
        </PrincipalContext.Provider>
      )
  }
}

/** Gidilecek giriş sayfası; şirket girişinde şirket bilinmiyorsa null. */
function signInTarget(type: SessionType) {
  if (type === 'account') return '/login'
  // Hesabı açık kişi yeni bağlantı istemez, şirketini seçer.
  if (
    type !== 'guest' &&
    !sessionStore.isSignedOut(type) &&
    sessionStore.hint('account')
  ) {
    return '/select?choose=1'
  }
  const companyId = sessionStore.lastCompanyId(type)
  if (companyId) return signInPath(type, companyId)
  return type === 'guest' ? null : '/login'
}

/** Giriş sayfası biliniyorsa yönlendirir, bilinmiyorsa açıklar. */
function SignInRedirect({ type }: { type: SessionType }) {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const target = signInTarget(type)

  useEffect(() => {
    if (!sessionStore.isSignedOut(type)) {
      rememberReturnTo(type, pathname + search)
    }
    if (target) void navigate(target, { replace: true })
  }, [type, pathname, search, target, navigate])

  if (target) return <LoadingState />
  return (
    <main className="p-6">
      <EmptyState
        icon={Lock}
        title="Oturum açmanız gerekiyor"
        description="Şirketinizin giriş sayfasını veya e-postanızdaki bağlantıyı kullanın."
      />
    </main>
  )
}

/** Rol uymazsa sayfa gösterilmez; oturum kapatılmaz. */
export function RequireStaffRole({ role }: { role: StaffRole }) {
  return useStaffPrincipal().role === role ? (
    <Outlet />
  ) : (
    <EmptyState
      icon={Lock}
      title="Bu sayfaya yetkiniz yok"
      description="Bu işlemi yalnızca şirket kurucusu yapabilir."
      action={
        <Button asChild variant="outline">
          <Link to="/app">Genel Bakış'a dön</Link>
        </Button>
      }
    />
  )
}
