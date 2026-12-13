import { FindOptionsWhere } from 'typeorm';
import { Ticket } from '../ticket/entities/ticket.entity.js';
import { RequesterContext } from './auth.types.js';

/** Müşterinin listeleyebileceği ticket'lar: yalnızca hesabına bağlı olanlar. */
export function customerTicketsWhere({
  companyId,
  id,
}: Extract<RequesterContext, { type: 'customer' }>): FindOptionsWhere<Ticket> {
  return { companyId, customerId: id };
}

/**
 * Müşteri veya misafirin erişebileceği ticket için sorgu koşulu; erişemeyeceği
 * açıkça belliyse null. Requester sorguları yalnızca bununla süzülmelidir.
 */
export function requesterTicketWhere(
  auth: RequesterContext,
  ticketId: string,
): FindOptionsWhere<Ticket> | null {
  const where = { id: ticketId, companyId: auth.companyId };
  if (auth.type === 'customer') return { ...where, customerId: auth.id };
  return ticketId === auth.ticketId ? where : null;
}
