import { Lock } from 'lucide-react'
import { Link } from 'react-router'

import { EmptyState } from '@/components/shared/empty-state'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

import { sessionStore, type GuestEndReason } from './session-store'
import { guestAccessPath } from './sign-in-path'

const linkClass = 'font-medium text-primary underline underline-offset-4'

export default function GuestAccessEnded({
  reason,
}: {
  reason: GuestEndReason
}) {
  const companyId = sessionStore.lastCompanyId('guest')
  const closed = reason === 'closed'
  const draft = sessionStore.guestDraft()

  return (
    <main className="space-y-4 p-6">
      <div role="alert">
        <EmptyState
          icon={Lock}
          title={
            closed
              ? 'Bu destek talebi kapatıldığı için artık erişilemiyor.'
              : 'Bu destek talebine erişiminiz sona erdi.'
          }
          description={
            closed
              ? 'Kapatılan talebe mesaj gönderemezsiniz.'
              : 'Talep kapatılmış veya e-posta adresi değiştirilmiş olabilir.'
          }
          action={
            companyId && (
              <div className="flex flex-col items-center gap-2 text-sm">
                <Link to={`/c/${companyId}`} className={linkClass}>
                  Destek portalına dön
                </Link>
                {!closed && (
                  <Link to={guestAccessPath(companyId)} className={linkClass}>
                    Talep açıksa yeni erişim bağlantısı isteyin
                  </Link>
                )}
              </div>
            )
          }
        />
      </div>
      {draft && (
        <div className="space-y-2">
          <Label htmlFor="unsent">Gönderilemeyen mesajınız</Label>
          <Textarea id="unsent" readOnly rows={5} value={draft} />
        </div>
      )}
    </main>
  )
}
