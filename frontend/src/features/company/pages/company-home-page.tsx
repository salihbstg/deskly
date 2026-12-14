import { Link, useParams } from 'react-router'

import { Button } from '@/components/ui/button'

import { CompanyPage } from '../company-page'

export function CompanyHomePage() {
  const { companyId = '' } = useParams()
  const base = `/c/${encodeURIComponent(companyId)}`

  return (
    <CompanyPage companyId={companyId} title="Destek portalı">
      {(company, pending) =>
        company ? (
          <nav aria-label="Destek seçenekleri" className="flex flex-col gap-2">
            {company.customerAccessMode === 'OPEN' && (
              <>
                <Button asChild>
                  <Link to={`${base}/new-ticket`}>Yeni talep aç</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to={`${base}/access`}>Açık talebimi görüntüle</Link>
                </Button>
              </>
            )}
            <Button asChild variant="outline">
              <Link to={`${base}/login`}>Müşteri girişi</Link>
            </Button>
            <Button asChild variant="link">
              <Link to={`${base}/staff-login`}>Personel girişi</Link>
            </Button>
          </nav>
        ) : (
          pending
        )
      }
    </CompanyPage>
  )
}
