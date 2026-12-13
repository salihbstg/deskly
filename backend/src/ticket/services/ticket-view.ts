import { Ticket } from '../entities/ticket.entity.js';

/** Requester'a dönen alanlar; atanan personel gösterilmez. */
export const ticketView = (t: Ticket) => ({
  id: t.id,
  categoryId: t.categoryId,
  subject: t.subject,
  status: t.status,
  createdAt: t.createdAt,
});
