import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ErrorCode } from '../../common/errors/error-code.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { staffTransaction } from '../../security/staff-transaction.js';
import { User } from '../../user/entities/user.entity.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { Ticket } from '../entities/ticket.entity.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';
import { TicketAssignmentService } from './ticket-assignment.service.js';

@Injectable()
export class ManualAssignmentService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly assignments: TicketAssignmentService,
    private readonly notifications: NotificationService,
  ) {}

  /**
   * Kilit sırası Company → Ticket → User. Kullanıcı değişiklikleri de şirket
   * satırını kilitlediği için hedefin aktifliği commit'e kadar değişmez.
   * Aynı çalışana istek etkisizdir.
   */
  assign(
    companyId: string,
    actorId: string,
    ticketId: string,
    employeeId: string,
  ) {
    const where = { id: ticketId, companyId };
    // DB küçük harf döner; aynı kişi büyük harfle gönderilirse de tanınmalı.
    const targetId = employeeId.toLowerCase();
    return staffTransaction(
      this.dataSource,
      companyId,
      actorId,
      async (manager) => {
        const ticket = await manager.findOne(Ticket, {
          where,
          lock: { mode: 'pessimistic_write' },
        });
        if (!ticket) throw new NotFoundException('Ticket bulunamadı.');

        const unchanged = ticket.assigneeId === targetId;
        if (!unchanged && ticket.status === TicketStatus.CLOSED) {
          throw new ConflictException(
            'Kapatılmış ticket’ın ataması değiştirilemez.',
            { errorCode: ErrorCode.TICKET_CLOSED },
          );
        }
        // Yok, başka şirkette, pasif veya Founder: ayırt edilmez.
        const employee = await manager.findOneBy(User, {
          id: targetId,
          companyId,
          ...(!unchanged && { role: UserRole.EMPLOYEE, isActive: true }),
        });
        if (!employee) {
          throw new NotFoundException('Atanacak aktif çalışan bulunamadı.', {
            errorCode: ErrorCode.ASSIGNEE_NOT_AVAILABLE,
          });
        }

        let current = ticket;
        if (!unchanged) {
          await this.assignments.assignManually(
            manager,
            ticket,
            employee.id,
            actorId,
          );
          await this.notifications.enqueue(manager, {
            companyId,
            ticketId: ticket.id,
            type: NotificationType.TICKET_ASSIGNED,
            recipientEmail: employee.email,
          });
          current = await manager.findOneByOrFail(Ticket, where);
        }
        return {
          id: current.id,
          status: current.status,
          assignee: { id: employee.id, fullName: employee.fullName },
          updatedAt: current.updatedAt,
        };
      },
      UserRole.EMPLOYEE,
    );
  }
}
