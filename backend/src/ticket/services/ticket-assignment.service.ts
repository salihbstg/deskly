import { Injectable } from '@nestjs/common';
import { EntityManager, IsNull, Not } from 'typeorm';
import { Company } from '../../company/entities/company.entity.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { User } from '../../user/entities/user.entity.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { TicketAssignmentHistory } from '../entities/ticket-assignment-history.entity.js';
import { Ticket } from '../entities/ticket.entity.js';
import { AssignmentMethod } from '../enums/assignment-method.enum.js';
import { AssignmentReason } from '../enums/assignment-reason.enum.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';

/**
 * Ticket ataması (dönüşümlü ve manuel). Tüm metotlar çağıranın transaction'ında çalışır;
 * çağıran önce lockCompany ile şirket satırını kilitlemelidir.
 */
@Injectable()
export class TicketAssignmentService {
  constructor(private readonly notifications: NotificationService) {}

  async lockCompany(manager: EntityManager, companyId: string): Promise<void> {
    await manager.findOne(Company, {
      where: { id: companyId },
      lock: { mode: 'for_no_key_update' },
    });
  }

  /** Yeni ticket'ı atar; aktif Employee yoksa atanmadan kalır. */
  async assignNew(
    manager: EntityManager,
    ticket: Ticket,
  ): Promise<string | null> {
    const next = await this.nextEmployee(manager, ticket.companyId);
    if (!next) return null;
    await this.assign(manager, ticket, next, AssignmentReason.NEW_TICKET);
    return next.id;
  }

  /** Kullanıcının kapanmamış ticket'larını dağıtır; kimse yoksa boş kalır. */
  async reassignFrom(
    manager: EntityManager,
    companyId: string,
    userId: string,
  ): Promise<void> {
    for (const ticket of await this.open(manager, companyId, userId)) {
      const next = await this.nextEmployee(manager, companyId);
      await this.assign(
        manager,
        ticket,
        next,
        AssignmentReason.ASSIGNEE_DEACTIVATED,
      );
    }
  }

  /** Atanmamış bekleyen ticket'ları eskiden yeniye dağıtır. */
  async drainUnassigned(
    manager: EntityManager,
    companyId: string,
  ): Promise<void> {
    for (const ticket of await this.open(manager, companyId, null)) {
      const next = await this.nextEmployee(manager, companyId);
      if (!next) return;
      await this.assign(
        manager,
        ticket,
        next,
        AssignmentReason.PENDING_BACKLOG,
      );
    }
  }

  /**
   * Dönüşüm sırasını etkilemez: lastAssignedAt güncellenmez. Kendine atayana
   * "atandı" e-postası gitmez; eski atanan hâlâ aktif Employee ise bilgilenir.
   */
  async assignManually(
    manager: EntityManager,
    { id, companyId, assigneeId }: Ticket,
    employee: User,
    actorId: string,
  ): Promise<void> {
    const employeeId = employee.id;
    await manager.update(Ticket, { id, companyId }, { assigneeId: employeeId });
    await manager.insert(TicketAssignmentHistory, {
      companyId,
      ticketId: id,
      previousAssigneeId: assigneeId,
      newAssigneeId: employeeId,
      method: AssignmentMethod.MANUAL,
      reason: AssignmentReason.MANUAL,
      assignedByUserId: actorId,
    });

    const scope = { companyId, ticketId: id };
    await this.notifications.cancelStaleAssignments(
      manager,
      scope,
      employee.email,
    );
    if (employeeId !== actorId) {
      await this.notifications.enqueue(manager, {
        ...scope,
        type: NotificationType.TICKET_ASSIGNED,
        recipientEmail: employee.email,
      });
    }
    const previous = assigneeId
      ? await manager.findOneBy(User, {
          id: assigneeId,
          companyId,
          role: UserRole.EMPLOYEE,
          isActive: true,
        })
      : null;
    if (previous) {
      await this.notifications.enqueue(manager, {
        ...scope,
        type: NotificationType.TICKET_UNASSIGNED,
        recipientEmail: previous.email,
      });
    }
  }

  private open(
    manager: EntityManager,
    companyId: string,
    assigneeId: string | null,
  ): Promise<Ticket[]> {
    return manager.find(Ticket, {
      where: {
        companyId,
        assigneeId: assigneeId ?? IsNull(),
        status: Not(TicketStatus.CLOSED),
      },
      order: { createdAt: 'ASC', id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
  }

  private nextEmployee(
    manager: EntityManager,
    companyId: string,
  ): Promise<User | null> {
    return manager.findOne(User, {
      where: { companyId, role: UserRole.EMPLOYEE, isActive: true },
      order: {
        lastAssignedAt: { direction: 'ASC', nulls: 'FIRST' },
        id: 'ASC',
      },
    });
  }

  private async assign(
    manager: EntityManager,
    ticket: Ticket,
    employee: User | null,
    reason: AssignmentReason,
  ): Promise<void> {
    const { id, companyId, assigneeId } = ticket;
    const next = employee?.id ?? null;
    await manager.update(Ticket, { id, companyId }, { assigneeId: next });
    await manager.insert(TicketAssignmentHistory, {
      companyId,
      ticketId: id,
      previousAssigneeId: assigneeId,
      newAssigneeId: next,
      method: AssignmentMethod.AUTO,
      reason,
    });
    const scope = { companyId, ticketId: id };
    await this.notifications.cancelStaleAssignments(
      manager,
      scope,
      employee?.email ?? null,
    );
    // Yeni ticket bildirimini oluşturma akışı yazar. Eski atanan pasif veya
    // Founder olduğu için otomatik devirde ona e-posta gitmez.
    if (employee && reason !== AssignmentReason.NEW_TICKET) {
      await this.notifications.enqueue(manager, {
        ...scope,
        type: NotificationType.TICKET_ASSIGNED,
        recipientEmail: employee.email,
      });
    }
    if (employee) {
      // now() transaction boyunca sabit kaldığı için sırayı bozardı.
      await manager.update(
        User,
        { id: employee.id, companyId },
        { lastAssignedAt: () => 'clock_timestamp()' },
      );
    }
  }
}
