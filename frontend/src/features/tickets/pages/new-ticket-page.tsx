import { Link } from 'react-router'

import { PageHeader } from '@/components/shared/page-header'
import { useFragmentParams } from '@/features/auth/use-fragment-params'
import { CompanyPage } from '@/features/company/company-page'
import type { ApiError } from '@/lib/api/api-error'

import { createGuestTicket } from '../api'
import { TicketForm } from '../ticket-form'

const TITLE = 'Yeni destek talebi'
/** Backend 20–200 karakter bekler; başlıkta gideceği için yalnızca ASCII. */
const TOKEN = /^[\x21-\x7e]{20,200}$/

const linkClass = 'font-medium underline underline-offset-4'

/** Doğrulama e-postasındaki bağlantı: /tickets/new#companyId=…&token=… */
export function NewTicketPage() {
  const params = useFragmentParams()
  const companyId = params.get('companyId')
  const token = params.get('token')

  if (!companyId || !token || !TOKEN.test(token)) {
    return (
      <div className="space-y-6">
        <PageHeader title={TITLE} />
        <p role="alert" className="text-sm text-muted-foreground">
          Bağlantı eksik veya hatalı. E-postanızdaki bağlantıyı yeniden açın.
        </p>
      </div>
    )
  }

  const base = `/c/${encodeURIComponent(companyId)}`
  const help = ({ code }: ApiError) => {
    switch (code) {
      case 'VERIFICATION_LINK_INVALID':
        return (
          <Link to={`${base}/new-ticket`} className={linkClass}>
            Yeni doğrulama bağlantısı isteyin
          </Link>
        )
      case 'CUSTOMER_LOGIN_REQUIRED':
        return (
          <Link to={`${base}/login`} className={linkClass}>
            Müşteri girişi yapın
          </Link>
        )
      case 'TICKET_ALREADY_ACTIVE':
        return (
          <Link to={`${base}/access`} className={linkClass}>
            Açık talebinize erişim bağlantısı isteyin
          </Link>
        )
      default:
        return null
    }
  }

  return (
    <CompanyPage companyId={companyId} title={TITLE}>
      {(company, pending) => {
        if (!company) return pending
        if (company.customerAccessMode !== 'OPEN') {
          return (
            <div className="space-y-2 text-sm">
              <p role="status">
                {company.customerAccessMode === 'RESTRICTED'
                  ? 'Bu şirkette talep açmak için müşteri girişi gerekir.'
                  : 'Bu şirkette talep açma henüz desteklenmiyor.'}
              </p>
              <Link to={`${base}/login`} className={linkClass}>
                Müşteri girişi
              </Link>
            </div>
          )
        }
        return (
          <TicketForm
            key={token}
            companyId={companyId}
            create={(ticket, files) => createGuestTicket(ticket, files, token)}
            errorHelp={help}
            success={(ticket) => (
              <div role="status" className="space-y-2 text-sm">
                <p className="font-medium">Talebiniz oluşturuldu.</p>
                <p className="break-words">Konu: {ticket.subject}</p>
                <p className="text-muted-foreground">
                  Talebinizi görüntülemek için e-postanıza gönderilecek erişim
                  bağlantısını kullanın.
                </p>
              </div>
            )}
          />
        )
      }}
    </CompanyPage>
  )
}
