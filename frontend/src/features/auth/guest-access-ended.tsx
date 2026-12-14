import { Lock } from 'lucide-react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'

import { sessionStore, type GuestEndReason } from './session-store'
import { signInPath } from './sign-in-path'

const linkClass = 'font-medium text-primary underline underline-offset-4'

export default function GuestAccessEnded({ reason }: { reason: GuestEndReason }) {
  const companyId = sessionStore.lastCompanyId('guest')
  const closed = reason === 'closed'

  return (
    <main className="p-6" role="alert">
      <EmptyState
        icon={Lock}
        title={
          closed
            ? 'Bu destek talebi kapatıldığı için artık erişilemiyor.'
            : 'Bu destek talebine erişiminiz sona erdi.'
        }
        description={
          closed
            ? undefined
            : 'Talep kapatılmış veya e-posta adresi değiştirilmiş olabilir.'
        }
        action={
          companyId && (
            <div className="flex flex-col items-center gap-2 text-sm">
              <Link to={`/c/${companyId}`} className={linkClass}>
                Destek portalına dön
              </Link>
              {!closed && (
                <Link
                  to={signInPath('guest', companyId)}
                  className={linkClass}
                >
                  Talep açıksa yeni erişim bağlantısı isteyin
                </Link>
              )}
            </div>
          )
        }
      />
    </main>
  )
}
