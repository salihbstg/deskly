export type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED'

/** POST /tickets alanları (dosyalar ve token ayrı taşınır). */
export interface NewTicket {
  categoryId: string
  subject: string
  message: string
}

/** POST /tickets yanıtı. */
export interface CreatedTicket {
  id: string
  categoryId: string
  subject: string
  status: TicketStatus
  createdAt: string
}

export interface NamedRef {
  id: string
  fullName: string
}

export interface CategoryRef {
  id: string
  name: string
  isActive: boolean
}

export interface Attachment {
  id: string
  fileName: string
  mimeType: string
  sizeBytes: number
}

export type SenderType = 'CUSTOMER' | 'EMPLOYEE'

/** GET /tickets öğesi. */
export interface StaffTicketSummary {
  id: string
  subject: string
  status: TicketStatus
  category: CategoryRef
  requesterEmail: string
  assignee: NamedRef | null
  createdAt: string
  updatedAt: string
}

/** GET /tickets/:ticketId mesajı; metin alanı burada `body`'dir. */
export interface StaffTicketMessage {
  id: string
  senderType: SenderType
  senderEmail: string | null
  sender: NamedRef | null
  body: string
  attachments: Attachment[]
  createdAt: string
}

export type AssignmentReason =
  | 'NEW_TICKET'
  | 'ASSIGNEE_DEACTIVATED'
  | 'PENDING_BACKLOG'
  | 'MANUAL'

export interface AssignmentHistoryEntry {
  previousAssignee: NamedRef | null
  newAssignee: NamedRef | null
  /** Otomatik atamada null. */
  assignedBy: NamedRef | null
  method: 'AUTO' | 'MANUAL'
  reason: AssignmentReason
  createdAt: string
}

/** GET /tickets/:ticketId; kullanılmayan geçmiş alanları tanımlanmadı. */
export interface StaffTicketDetail {
  id: string
  subject: string
  status: TicketStatus
  category: CategoryRef
  requester: {
    email: string
    customerId: string | null
    fullName: string | null
  }
  assignee: NamedRef | null
  messages: StaffTicketMessage[]
  /** Eskiden yeniye sıralı gelir. */
  assignmentHistory: AssignmentHistoryEntry[]
  resolvedAt: string | null
  autoCloseAt: string | null
  closedAt: string | null
  createdAt: string
  updatedAt: string
}

/** GET /my/tickets mesajı; personel kimliği dönmez. */
export interface RequesterMessage {
  id: string
  senderType: SenderType
  content: string
  createdAt: string
  attachments: Attachment[]
}

/** GET /tickets filtreleri. */
export type TicketFilters = {
  page?: number
  limit?: number
  status?: TicketStatus
  categoryId?: string
  /** UUID veya atanmamışlar için "none". */
  assigneeId?: string
  /** Yalnızca bu müşteri hesabına bağlı talepler. */
  customerId?: string
  subject?: string
  email?: string
  createdFrom?: string
  createdTo?: string
}
