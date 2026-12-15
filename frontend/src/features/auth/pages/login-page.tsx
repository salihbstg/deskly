import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'

import { PageHeader } from '@/components/shared/page-header'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { publicCompanyQuery } from '@/features/company/queries'

import { sessionStore } from '../session-store'
import { signInPath } from '../sign-in-path'
import { COMPANY_SESSION_TYPES, type CompanySessionType } from '../types'

const OPEN: Record<CompanySessionType, { to: string; label: string }> = {
  staff: { to: '/app', label: 'Personel paneline git' },
  customer: { to: '/portal', label: 'Destek taleplerime git' },
  guest: { to: '/guest/ticket', label: 'Misafir talebime git' },
}
const SIGN_IN: Record<CompanySessionType, string> = {
  staff: 'Personel girişi',
  customer: 'Müşteri girişi',
  guest: 'Misafir erişimi',
}
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/**
 * Giriş şirkete özeldir ve backend'de e-postadan şirket bulan bir uç yoktur.
 * Bu yüzden şirket adresi istenir; tarayıcının bildiği şirketler listelenir.
 */
export function LoginPage() {
  const navigate = useNavigate()
  const [value, setValue] = useState('')
  const [error, setError] = useState<string>()
  const sessions = COMPANY_SESSION_TYPES.filter((type) =>
    sessionStore.hint(type),
  )
  const known = new Map<string, CompanySessionType[]>()
  for (const type of COMPANY_SESSION_TYPES) {
    const id = sessionStore.lastCompanyId(type)
    if (id) known.set(id, [...(known.get(id) ?? []), type])
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const id = UUID.exec(value)?.[0]
    if (id) void navigate(`/c/${id.toLowerCase()}`)
    else setError('Şirketinizin portal adresini veya şirket kimliğini girin.')
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Giriş yap"
        description="Deskly'de giriş her şirketin kendi portalından yapılır."
      />

      {sessions.length > 0 && (
        <section aria-label="Açık oturumlar" className="space-y-2">
          {sessions.map((type) => (
            <Button key={type} asChild className="w-full">
              <Link to={OPEN[type].to}>{OPEN[type].label}</Link>
            </Button>
          ))}
        </section>
      )}

      {[...known].map(([companyId, types]) => (
        <KnownCompany key={companyId} companyId={companyId} types={types} />
      ))}

      <form noValidate className="space-y-3" onSubmit={submit}>
        <TextField
          id="company"
          label="Şirket portal adresi"
          hint="Şirketinizin paylaştığı bağlantıyı yapıştırın."
          error={error}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setError(undefined)
          }}
        />
        <Button type="submit" variant="outline" className="w-full">
          Portala git
        </Button>
      </form>

      <p className="text-center text-sm text-muted-foreground">
        Şirketiniz henüz Deskly kullanmıyor mu?{' '}
        <Link
          to="/register"
          className="text-primary underline underline-offset-4"
        >
          Şirket oluşturun
        </Link>
      </p>
    </div>
  )
}

function KnownCompany({
  companyId,
  types,
}: {
  companyId: string
  types: CompanySessionType[]
}) {
  const company = useQuery(publicCompanyQuery(companyId))
  // Silinmiş veya pasif şirket listelenmez.
  if (!company.data) return null
  const name = company.data.name

  return (
    <section aria-label={name} className="space-y-2 rounded-lg border p-3">
      <h2 className="font-semibold wrap-anywhere">{name}</h2>
      <div className="flex flex-wrap gap-2">
        {types.map((type) => (
          <Button key={type} asChild variant="outline" size="sm">
            <Link to={signInPath(type, companyId)}>{SIGN_IN[type]}</Link>
          </Button>
        ))}
      </div>
    </section>
  )
}
