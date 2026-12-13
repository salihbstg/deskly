import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { ErrorCode } from '../../common/errors/error-code.js';
import { Company } from '../../company/entities/company.entity.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { staffTransaction } from '../../security/staff-transaction.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { TicketStatusHistory } from '../entities/ticket-status-history.entity.js';
import { Ticket } from '../entities/ticket.entity.js';
import { StatusChangeActorType } from '../enums/status-change-actor-type.enum.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';

/**
 * Çalışanın yapabileceği geçişler (DB'deki chk_status_history_allowed_transition
 * ile aynı). RESOLVED yalnızca müşteri mesajıyla açılır veya sistemce kapanır.
 */
const EMPLOYEE_TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  [TicketStatus.OPEN]: [
    TicketStatus.IN_PROGRESS,
    TicketStatus.RESOLVED,
    TicketStatus.CLOSED,
  ],
  [TicketStatus.IN_PROGRESS]: [TicketStatus.RESOLVED, TicketStatus.CLOSED],
  [TicketStatus.RESOLVED]: [],
  [TicketStatus.CLOSED]: [],
};

const view = (t: Ticket) => ({
  id: t.id,
  status: t.status,
  resolvedAt: t.resolvedAt,
  autoCloseAt: t.autoCloseAt,
  closedAt: t.closedAt,
  updatedAt: t.updatedAt,
});

@Injectable()
export class TicketStatusService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Kilit sırası Company → Ticket. Durum, geçmiş ve bildirim tek
   * transaction'dadır. Aynı duruma istek etkisizdir.
   */
  change(
    companyId: string,
    userId: string,
    ticketId: string,
    status: TicketStatus,
  ) {
    const where = { id: ticketId, companyId };
    return staffTransaction(
      this.dataSource,
      companyId,
      userId,
      async (manager) => {
        const ticket = await manager.findOne(Ticket, {
          where,
          lock: { mode: 'pessimistic_write' },
        });
        if (!ticket) throw new NotFoundException('Ticket bulunamadı.');
        if (ticket.status === status) return view(ticket);
        this.assertAllowed(ticket.status, status);

        await manager.update(Ticket, where, {
          status,
          ...(await this.timestamps(manager, companyId, status)),
        });
        await manager.insert(TicketStatusHistory, {
          companyId,
          ticketId: ticket.id,
          previousStatus: ticket.status,
          newStatus: status,
          actorType: StatusChangeActorType.USER,
          changedByUserId: userId,
        });
        await this.notifications.enqueue(manager, {
          companyId,
          ticketId: ticket.id,
          type: NotificationType.STATUS_CHANGED,
          recipientEmail: ticket.requesterEmail,
        });
        return view(await manager.findOneByOrFail(Ticket, where));
      },
      UserRole.EMPLOYEE,
    );
  }

  private assertAllowed(from: TicketStatus, to: TicketStatus): void {
    if (from === TicketStatus.CLOSED) {
      throw new ConflictException(
        'Kapatılmış ticket’ın durumu değiştirilemez.',
        {
          errorCode: ErrorCode.TICKET_CLOSED,
        },
      );
    }
    if (!EMPLOYEE_TRANSITIONS[from].includes(to)) {
      throw new ConflictException(
        `Ticket durumu ${from} iken ${to} yapılamaz.`,
        { errorCode: ErrorCode.INVALID_STATUS_TRANSITION },
      );
    }
  }

  private async timestamps(
    manager: EntityManager,
    companyId: string,
    status: TicketStatus,
  ) {
    const empty = { resolvedAt: null, autoCloseAt: null, closedAt: null };
    const now = new Date();
    if (status === TicketStatus.CLOSED) return { ...empty, closedAt: now };
    if (status !== TicketStatus.RESOLVED) return empty;
    const { autoCloseHours } = await manager.findOneByOrFail(Company, {
      id: companyId,
    });
    return {
      ...empty,
      resolvedAt: now,
      autoCloseAt: new Date(now.getTime() + autoCloseHours * 3_600_000),
    };
  }
}
