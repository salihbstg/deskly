import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2 } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '@/components/shared/confirm-dialog'
import { FormError } from '@/components/shared/form-error'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useSingleFlight } from '@/lib/use-single-flight'

import { EMPLOYEE_TRANSITIONS, TICKET_STATUSES } from '../status'
import type { StaffTicketDetail, TicketStatus } from '../types'
import { assignTicket, changeStatus } from './api'
import { employeesQuery, ticketKeys } from './queries'

/** Hata halinde de yenilenir: ticket başkasınca değiştirilmiş olabilir. */
function useTicketMutation<T>(run: (value: T) => Promise<unknown>) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: run,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: ticketKeys.all }),
  })
  const submit = useSingleFlight((value: T) =>
    mutation.mutateAsync(value).then(
      () => {},
      () => {},
    ),
  )
  return { mutation, submit }
}

/** Yalnızca Employee için gösterilir. */
export function TicketActions({ ticket }: { ticket: StaffTicketDetail }) {
  if (ticket.status === 'CLOSED') {
    return (
      <p className="text-sm text-muted-foreground">
        Talep kapalı; durumu ve ataması değiştirilemez.
      </p>
    )
  }
  return (
    <div className="space-y-4">
      <Assignment ticket={ticket} />
      <StatusActions ticket={ticket} />
    </div>
  )
}

function Assignment({ ticket }: { ticket: StaffTicketDetail }) {
  const employees = useQuery(employeesQuery('EMPLOYEE'))
  const [selected, setSelected] = useState('')
  const { mutation, submit } = useTicketMutation((employeeId: string) =>
    assignTicket(ticket.id, employeeId),
  )
  const value = selected || ticket.assignee?.id || ''

  return (
    <div className="space-y-2">
      <Label htmlFor="assignee">Çalışan ata</Label>
      <div className="flex gap-2">
        <Select value={value} onValueChange={setSelected}>
          <SelectTrigger id="assignee" className="w-full min-w-0">
            <SelectValue placeholder="Çalışan seçin" />
          </SelectTrigger>
          <SelectContent>
            {(employees.data ?? []).map((employee) => (
              <SelectItem key={employee.id} value={employee.id}>
                {employee.fullName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          disabled={
            !selected || selected === ticket.assignee?.id || mutation.isPending
          }
          onClick={() => void submit(selected)}
        >
          {mutation.isPending && (
            <Loader2 aria-hidden="true" className="animate-spin" />
          )}
          Ata
        </Button>
      </div>
      {employees.isError && (
        <p role="alert" className="text-sm text-destructive">
          Çalışan listesi alınamadı.
        </p>
      )}
      <FormError error={mutation.error} />
      {mutation.isSuccess && (
        <p role="status" className="text-sm text-success">
          Atama güncellendi.
        </p>
      )}
    </div>
  )
}

function StatusActions({ ticket }: { ticket: StaffTicketDetail }) {
  const [confirm, setConfirm] = useState<TicketStatus | null>(null)
  const { mutation, submit } = useTicketMutation((status: TicketStatus) =>
    changeStatus(ticket.id, status),
  )
  const targets = EMPLOYEE_TRANSITIONS[ticket.status]
  const apply = (status: TicketStatus) =>
    void submit(status).then(() => setConfirm(null))

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Durumu değiştir</p>
      {targets.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Çözülen talep, müşteri yazarsa yeniden açılır.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {targets.map((status) => (
            <Button
              key={status}
              variant="outline"
              size="sm"
              disabled={mutation.isPending}
              // Geri alınamayan geçişler onay ister.
              onClick={() =>
                status === 'IN_PROGRESS' ? apply(status) : setConfirm(status)
              }
            >
              {TICKET_STATUSES[status].label} yap
            </Button>
          ))}
        </div>
      )}
      <FormError error={mutation.error} />
      {mutation.isSuccess && (
        <p role="status" className="text-sm text-success">
          Durum güncellendi.
        </p>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`Talep "${confirm ? TICKET_STATUSES[confirm].label : ''}" yapılsın mı?`}
        description={
          confirm === 'CLOSED'
            ? 'Kapatılan talep yeniden açılamaz ve mesaj alamaz.'
            : 'Bu durumdan elle geri dönemezsiniz.'
        }
        confirmLabel="Onayla"
        pending={mutation.isPending}
        onConfirm={() => confirm && apply(confirm)}
      />
    </div>
  )
}
