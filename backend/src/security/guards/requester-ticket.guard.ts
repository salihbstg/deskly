import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { DataSource } from 'typeorm';
import { Ticket } from '../../ticket/entities/ticket.entity.js';
import { AuthContext } from '../auth.types.js';
import { requesterTicketWhere } from '../requester-scope.js';

/**
 * `:ticketId` parametreli requester route'ları içindir; global AuthGuard'dan
 * sonra çalışır. Erişilemeyen ticket'ın varlığı sızdırılmaz: 404.
 */
@Injectable()
export class RequesterTicketGuard implements CanActivate {
  constructor(private readonly dataSource: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { auth, params } = context
      .switchToHttp()
      .getRequest<{ auth?: AuthContext; params: { ticketId?: string } }>();
    if (!auth || auth.type === 'staff') throw new ForbiddenException();

    // Guard'lar pipe'lardan önce çalışır; UUID burada doğrulanır.
    const id = params.ticketId?.toLowerCase();
    const where = id && isUUID(id) ? requesterTicketWhere(auth, id) : null;
    const allowed =
      where && (await this.dataSource.getRepository(Ticket).existsBy(where));
    if (!allowed) throw new NotFoundException('Ticket bulunamadı.');
    return true;
  }
}
