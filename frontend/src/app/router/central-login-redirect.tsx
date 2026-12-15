import { Navigate, useParams } from 'react-router'

/** Eski giriş adresleri merkezi girişe gider; şirket yalnızca ipucudur. */
export function CentralLoginRedirect({ as }: { as?: 'staff' | 'customer' }) {
  const { companyId } = useParams()
  const search =
    as && companyId ? `?${new URLSearchParams({ company: companyId, as })}` : ''
  return <Navigate to={`/login${search}`} replace />
}
