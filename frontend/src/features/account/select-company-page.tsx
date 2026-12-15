import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { ErrorState } from '@/components/shared/error-state'
import { FormError } from '@/components/shared/form-error'
import { LoadingState } from '@/components/shared/loading-state'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import {
  claimMembership,
  declineMembership,
  enterContext,
  listMemberships,
} from '@/features/auth/api'
import { sessionKey } from '@/features/auth/queries'
import { consumeReturnTo } from '@/features/auth/return-to'
import { SignOutButton } from '@/features/auth/sign-out-button'
import type { Membership } from '@/features/auth/types'
import { ApiError } from '@/lib/api/api-error'

const AREA = { staff: 'Personel paneli', customer: 'Müşteri portalı' }
const KIND = { staff: 'personel', customer: 'müşteri' }
const id = (m: Membership) => `${m.type}:${m.companyId}`

/** Üyelik onayı ve çalışılacak şirketin seçimi. */
export function SelectCompanyPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params] = useSearchParams()
  const queryKey = [...sessionKey('account'), 'memberships']
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => listMemberships(signal),
    staleTime: 0,
  })
  const enter = useMutation({
    mutationFn: async ({ type, companyId }: Membership) => {
      await enterContext(type, companyId)
      await navigate(consumeReturnTo(type), { replace: true })
    },
  })
  const decide = useMutation({
    mutationFn: ({ membership, mine }: Decision) =>
      (mine ? claimMembership : declineMembership)(membership),
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  })

  // Ekran ilk açıldığında tek üyelik varsa ve sorulacak bir şey yoksa geçilir.
  const decided = useRef(false)
  const choose = params.has('choose')
  const { data } = query
  const { mutate } = enter
  useEffect(() => {
    if (!data || decided.current) return
    decided.current = true
    if (!choose && data.memberships.length === 1 && data.pending.length === 0) {
      mutate(data.memberships[0])
    }
  }, [data, choose, mutate])

  if (query.isPending) return <LoadingState />
  if (query.isError) {
    return (
      <ErrorState
        message={query.error.message}
        onRetry={() => void query.refetch()}
      />
    )
  }

  const { memberships, pending } = query.data
  const reauth =
    enter.error instanceof ApiError && enter.error.code === 'REAUTH_REQUIRED'

  return (
    <div className="space-y-6">
      <PageHeader title="Şirket seçin" />
      {memberships.length === 0 && pending.length === 0 && (
        <p className="text-sm text-muted-foreground">
          Hesabınıza bağlı bir şirket yok.
        </p>
      )}
      {memberships.length > 0 && (
        <ul aria-label="Şirketlerim" className="space-y-2">
          {memberships.map((m) => (
            <li key={id(m)}>
              <Button
                variant="outline"
                className="h-auto w-full flex-col items-start py-3 whitespace-normal"
                disabled={enter.isPending}
                onClick={() => enter.mutate(m)}
              >
                <span className="font-semibold wrap-anywhere">
                  {m.companyName}
                </span>
                <span className="text-xs text-muted-foreground">
                  {AREA[m.type]}
                </span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      <FormError error={enter.error} />
      {reauth && (
        <Button asChild className="w-full">
          <Link to="/login">Yeniden giriş yap</Link>
        </Button>
      )}
      {pending.length > 0 && (
        <section aria-labelledby="pending-title" className="space-y-3">
          <h2 id="pending-title" className="font-semibold">
            Bu üyelikler sizin mi?
          </h2>
          <p className="text-sm text-muted-foreground">
            E-posta adresinizle kayıtlı. Onaylamadıkça hesabınıza bağlanmaz.
          </p>
          <ul className="space-y-2">
            {pending.map((m) => (
              <li key={id(m)} className="space-y-2 rounded-lg border p-3">
                <p className="text-sm">
                  <span className="font-medium wrap-anywhere">
                    {m.companyName}
                  </span>{' '}
                  ({KIND[m.type]})
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={decide.isPending}
                    onClick={() => decide.mutate({ membership: m, mine: true })}
                  >
                    Evet, benim
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={decide.isPending}
                    onClick={() =>
                      decide.mutate({ membership: m, mine: false })
                    }
                  >
                    Benim değil
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <FormError error={decide.error} />
        </section>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/register">Şirket oluştur</Link>
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link to="/account">Hesabım</Link>
        </Button>
        <SignOutButton type="account" />
      </div>
    </div>
  )
}

interface Decision {
  membership: Membership
  mine: boolean
}
