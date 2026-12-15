import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { Button } from '@/components/ui/button'

import {
  activateCustomer,
  approveCustomer,
  deactivateCustomer,
  blockCustomer,
  customerKeys,
  revokeApproval,
  unblockCustomer,
  updateCustomer,
  type Customer,
} from './api'
import type { NoticeValue } from './notice'

interface Action {
  label: string
  title: string
  description: (customer: Customer) => string
  done: string
  run: (customer: Customer) => Promise<unknown>
  destructive?: boolean
}

const ACTIONS = {
  approve: {
    label: 'Onayla',
    title: 'Müşteri onaylansın mı?',
    description: (c) =>
      `${c.fullName} (${c.email}), kısıtlı modda talep açabilir.`,
    done: 'Müşteri onaylandı.',
    run: (c) => approveCustomer(c.id),
  },
  revoke: {
    label: 'Onayı kaldır',
    title: 'Onay kaldırılsın mı?',
    description: (c) =>
      `${c.fullName} kısıtlı modda yeni talep açamaz. Mevcut talepleri etkilenmez.`,
    done: 'Onay kaldırıldı.',
    run: (c) => revokeApproval(c.id),
    destructive: true,
  },
  block: {
    label: 'Engelle',
    title: 'E-posta adresi engellensin mi?',
    description: (c) =>
      `${c.email} yeni talep açamaz ve mesaj gönderemez. Açık talepleri kapatılmaz.`,
    done: 'Müşteri engellendi.',
    run: (c) => blockCustomer(c.id),
    destructive: true,
  },
  unblock: {
    label: 'Engeli kaldır',
    title: 'Engel kaldırılsın mı?',
    description: (c) => `${c.email} yeniden talep açıp mesaj gönderebilir.`,
    done: 'Engel kaldırıldı.',
    run: (c) => unblockCustomer(c.id),
  },
  deactivate: {
    label: 'Üyeliği kapat',
    title: 'Müşteri üyeliği kapatılsın mı?',
    description: (c) =>
      `${c.fullName} bu şirketin portalına giremez. Kayıt ve talepleri silinmez; diğer şirketler etkilenmez.`,
    done: 'Müşteri üyeliği kapatıldı.',
    run: (c) => deactivateCustomer(c.id),
    destructive: true,
  },
  activate: {
    label: 'Üyeliği aç',
    title: 'Müşteri üyeliği açılsın mı?',
    description: (c) => `${c.fullName} portala yeniden girebilir.`,
    done: 'Müşteri üyeliği açıldı.',
    run: (c) => activateCustomer(c.id),
  },
  cancelEmail: {
    label: 'E-posta değişikliğini iptal et',
    title: 'Değişiklik iptal edilsin mi?',
    description: (c) =>
      `${c.pendingEmail} için gönderilen doğrulama bağlantısı geçersiz olur.`,
    done: 'E-posta değişikliği iptal edildi.',
    // Mevcut adresi göndermek bekleyen isteği iptal eder.
    run: (c) => updateCustomer(c.id, { email: c.email }),
  },
} satisfies Record<string, Action>

export type ActionKind = keyof typeof ACTIONS

/** Verilen işlemlerin düğmeleri ve ortak onay penceresi. */
export function CustomerActions({
  customer,
  kinds,
  onResult,
}: {
  customer: Customer
  kinds: ActionKind[]
  onResult: (notice: NoticeValue) => void
}) {
  const queryClient = useQueryClient()
  const [kind, setKind] = useState<ActionKind>()
  const action: Action | undefined = kind && ACTIONS[kind]
  const mutation = useMutation({
    mutationFn: (selected: Action) => selected.run(customer),
    onMutate: () => onResult(undefined),
    onSuccess: (_, selected) => onResult({ ok: selected.done }),
    onError: (error) => onResult({ error }),
    onSettled: () => {
      setKind(undefined)
      void queryClient.invalidateQueries({ queryKey: customerKeys.blocked })
      return queryClient.invalidateQueries({ queryKey: customerKeys.all })
    },
  })

  return (
    <div className="flex flex-wrap gap-2">
      {kinds.map((item) => (
        <Button
          key={item}
          variant="outline"
          size="sm"
          disabled={mutation.isPending}
          aria-label={`${ACTIONS[item].label}: ${customer.fullName}`}
          onClick={() => setKind(item)}
        >
          {ACTIONS[item].label}
        </Button>
      ))}
      {action && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && setKind(undefined)}
          title={action.title}
          description={action.description(customer)}
          confirmLabel={action.label}
          destructive={action.destructive}
          pending={mutation.isPending}
          onConfirm={() => mutation.mutate(action)}
        />
      )}
    </div>
  )
}
