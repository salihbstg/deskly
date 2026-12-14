import { CircleCheck, CircleDot, Clock, Lock } from 'lucide-react'

import type { TicketStatus } from './types'

export const TICKET_STATUSES = {
  OPEN: { label: 'Açık', variant: 'info', icon: CircleDot },
  IN_PROGRESS: { label: 'İşlemde', variant: 'warning', icon: Clock },
  RESOLVED: { label: 'Çözüldü', variant: 'success', icon: CircleCheck },
  CLOSED: { label: 'Kapalı', variant: 'secondary', icon: Lock },
} as const

export const STATUS_VALUES = Object.keys(TICKET_STATUSES) as TicketStatus[]

/** backend ticket-status.service.ts içindeki çalışan geçişleriyle aynı. */
export const EMPLOYEE_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  OPEN: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['RESOLVED', 'CLOSED'],
  RESOLVED: [],
  CLOSED: [],
}
