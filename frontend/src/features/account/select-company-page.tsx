import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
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
import {
  consumeReturnTo,
  forgetReturnTo,
  pendingTicket,
  rememberReturnTo,
  ticketLinkPath,
  ticketPath,
  type TicketTarget,
} from '@/features/auth/return-to'
import { logout } from '@/features/auth/session-refresh'
import { SignOutButton } from '@/features/auth/sign-out-button'
import type { Membership } from '@/features/auth/types'
import { ApiError } from '@/lib/api/api-error'

const AREA = { staff: 'Personel paneli', customer: 'Müşteri portalı' }
const KIND = { staff: 'personel', customer: 'müşteri' }
const id = (m: Membership) => `${m.type}:${m.companyId}`
const opens = (target: TicketTarget | null, m: Membership) =>
  target?.type === m.type && target.companyId === m.companyId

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
  // Bildirimden gelindiyse açılmak istenen talep.
  const [target] = useState(pendingTicket)
  const enter = useMutation({
    mutationFn: async (membership: Membership) => {
      const { type, companyId } = membership
      await enterContext(type, companyId)
      const ticket = opens(target, membership) ? ticketPath(target!) : null
      if (target) forgetReturnTo('account')
      await navigate(ticket ?? consumeReturnTo(type), { replace: true })
    },
  })
  const switchAccount = useMutation({
    mutationFn: async () => {
      await logout('account')
      // Yeni hesapla girişten sonra aynı talebe dönülür.
      rememberReturnTo('account', ticketLinkPath(target!))
      await navigate('/login', { replace: true })
    },
    networkMode: 'always',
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
  const openedTarget = useRef(false)
  useEffect(() => {
    if (!data) return
    // Talebin üyeliği varsa (ör. az önce onaylandıysa) doğrudan açılır.
    const wanted = data.memberships.find((m) => opens(target, m))
    if (wanted && !openedTarget.current) {
      openedTarget.current = true
      decided.current = true
      mutate(wanted)
      return
    }
    if (decided.current) return
    decided.current = true
    if (
      !target &&
      !choose &&
      data.memberships.length === 1 &&
      data.pending.length === 0
    ) {
      mutate(data.memberships[0])
    }
  }, [data, choose, target, mutate])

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

  const hasTarget = memberships.some((m) => opens(target, m))
  const claimable = pending.some((m) => opens(target, m))

  return (
    <div className="space-y-6">
      <PageHeader title="Şirket seçin" />
      {target && !hasTarget && (
        <div role="status" className="space-y-2 rounded-lg border p-3 text-sm">
          <p>
            {claimable
              ? 'Talebi açmak için aşağıdaki üyeliği onaylayın.'
              : 'Açmak istediğiniz talep bu hesaba bağlı bir üyelikte değil.'}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={switchAccount.isPending}
            onClick={() => switchAccount.mutate()}
          >
            Farklı hesapla giriş yap
          </Button>
          <FormError error={switchAccount.error} />
        </div>
      )}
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
