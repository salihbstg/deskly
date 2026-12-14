import { STATUS_VALUES } from '../status'
import type { TicketFilters } from '../types'

const PAGE_SIZE = 10

/** "YYYY-MM-DD" → yerel günün başlangıcı (+ek gün), saat dilimli ISO değeri. */
function dayStart(value: string | null, addDays = 0) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value ?? '')
  if (!match) return undefined
  const [, year, month, day] = match.map(Number)
  return new Date(year, month - 1, day + addDays).toISOString()
}

/** Adres parametrelerini GET /tickets sorgusuna çevirir. */
export function toTicketFilters(params: URLSearchParams): TicketFilters {
  const text = (name: string) => params.get(name)?.trim() || undefined
  const page = Number(params.get('page'))
  return {
    page: Number.isInteger(page) && page > 1 ? page : 1,
    limit: PAGE_SIZE,
    status: STATUS_VALUES.find((status) => status === params.get('status')),
    categoryId: text('categoryId'),
    assigneeId: text('assigneeId'),
    subject: text('subject'),
    email: text('email'),
    createdFrom: dayStart(params.get('from')),
    // createdTo hariçtir: seçilen günün tamamı için ertesi günün başı.
    createdTo: dayStart(params.get('to'), 1),
  }
}
