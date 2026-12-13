import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, FindOptionsWhere, In } from 'typeorm';
import { paginate, PaginationQueryDto } from '../../common/pagination.js';
import { Company } from '../../company/entities/company.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { BlockedEmailService } from '../../customer/services/blocked-email.service.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import type { RequesterContext } from '../../security/auth.types.js';
import { requesterTicketWhere } from '../../security/requester-scope.js';
import { staffTransaction } from '../../security/staff-transaction.js';
import { User } from '../../user/entities/user.entity.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import {
  AttachmentService,
  AttachmentView,
} from '../attachments/attachment.service.js';
import { TicketMessage } from '../entities/ticket-message.entity.js';
import { TicketStatusHistory } from '../entities/ticket-status-history.entity.js';
import { Ticket } from '../entities/ticket.entity.js';
import { MessageSenderType } from '../enums/message-sender-type.enum.js';
import { StatusChangeActorType } from '../enums/status-change-actor-type.enum.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';
import { ErrorCode } from '../../common/errors/error-code.js';

const notFound = () => new NotFoundException('Ticket bulunamadı.');

/** Requester'a personel kimliği ve e-posta adresi verilmez. */
const requesterView = (
  m: TicketMessage,
  attachments: AttachmentView[] = [],
) => ({
  id: m.id,
  senderType: m.senderType,
  content: m.body,
  createdAt: m.createdAt,
  attachments,
});

const staffView = (
  m: TicketMessage,
  users: Map<string, string>,
  attachments?: AttachmentView[],
) => ({
  ...requesterView(m, attachments),
  senderEmail: m.senderEmail,
  sender: m.senderUserId
    ? { id: m.senderUserId, fullName: users.get(m.senderUserId) ?? null }
    : null,
});

/**
 * Yazmalar şirket satırını kilitleyen tek transaction'dadır; engelleme,
 * pasifleştirme ve durum değişiklikleri aynı kilitle sıraya girer.
 */
@Injectable()
export class TicketMessageService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly notifications: NotificationService,
    private readonly blockedEmails: BlockedEmailService,
    private readonly attachments: AttachmentService,
  ) {}

  /** Çalışan mesajı durumu değiştirmez. */
  async createStaff(
    companyId: string,
    userId: string,
    ticketId: string,
    content: string,
    uploads?: Express.Multer.File[],
  ) {
    const files = await this.attachments.prepare(uploads);
    const where = { id: ticketId, companyId };
    if (files.count) {
      // Reddedileceği belli istek depoya dosya göndermesin.
      const { manager } = this.dataSource;
      const ticket = await this.openTicket(manager, where);
      await files.assertWithinLimits(manager, ticket);
    }
    return files.run(companyId, (body) =>
      staffTransaction(
        this.dataSource,
        companyId,
        userId,
        body(async (manager) => {
          const ticket = await this.openTicket(manager, where, true);
          const message = await this.save(manager, ticket, content, {
            senderType: MessageSenderType.EMPLOYEE,
            senderUserId: userId,
          });
          const attached = await files.attach(manager, ticket, message.id);
          await this.notify(manager, ticket, ticket.requesterEmail);
          const users = await this.users(manager, companyId, [message]);
          return staffView(message, users, attached);
        }),
        UserRole.EMPLOYEE,
      ),
    );
  }

  async createRequester(
    auth: RequesterContext,
    ticketId: string,
    content: string,
    uploads?: Express.Multer.File[],
  ) {
    const where = requesterTicketWhere(auth, ticketId);
    if (!where) throw notFound();

    const files = await this.attachments.prepare(uploads);
    if (files.count) {
      // Nihai kontroller transaction'da, kilit altında tekrarlanır.
      const { manager } = this.dataSource;
      await this.assertCompanyActive(manager, auth.companyId);
      const ticket = await this.openTicket(manager, where);
      await this.requesterEmail(manager, auth, ticket);
      await files.assertWithinLimits(manager, ticket);
    }
    return files.run(auth.companyId, (body) =>
      this.dataSource.transaction(
        body(async (manager) => {
          await this.assertCompanyActive(manager, auth.companyId, true);
          const ticket = await this.openTicket(manager, where, true);
          const email = await this.requesterEmail(manager, auth, ticket);
          const message = await this.save(manager, ticket, content, {
            senderType: MessageSenderType.CUSTOMER,
            senderEmail: email,
          });
          const attached = await files.attach(manager, ticket, message.id);
          if (ticket.status === TicketStatus.RESOLVED) {
            await this.reopen(manager, ticket, email);
          }
          if (ticket.assigneeId) {
            const assignee = await manager.findOneByOrFail(User, {
              id: ticket.assigneeId,
              companyId: ticket.companyId,
            });
            await this.notify(manager, ticket, assignee.email);
          }
          return requesterView(message, attached);
        }),
      ),
    );
  }

  async findStaff(
    companyId: string,
    ticketId: string,
    query: PaginationQueryDto,
  ) {
    const { messages, total } = await this.page(
      { id: ticketId, companyId },
      query,
    );
    const users = await this.users(
      this.dataSource.manager,
      companyId,
      messages,
    );
    const attached = await this.attachedTo(companyId, messages);
    return paginate(
      messages.map((m) => staffView(m, users, attached.get(m.id))),
      total,
      query,
    );
  }

  async findRequester(
    auth: RequesterContext,
    ticketId: string,
    query: PaginationQueryDto,
  ) {
    const where = requesterTicketWhere(auth, ticketId);
    if (!where) throw notFound();
    const { messages, total } = await this.page(where, query);
    const attached = await this.attachedTo(auth.companyId, messages);
    return paginate(
      messages.map((m) => requesterView(m, attached.get(m.id))),
      total,
      query,
    );
  }

  private attachedTo(companyId: string, messages: TicketMessage[]) {
    return this.attachments.byMessage(
      this.dataSource.manager,
      companyId,
      messages.map((m) => m.id),
    );
  }

  private async page(
    where: FindOptionsWhere<Ticket>,
    { page, limit }: PaginationQueryDto,
  ) {
    const { manager } = this.dataSource;
    const ticket = await manager.findOneBy(Ticket, where);
    if (!ticket) throw notFound();
    const [messages, total] = await manager.findAndCount(TicketMessage, {
      where: { companyId: ticket.companyId, ticketId: ticket.id },
      order: { createdAt: 'ASC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { messages, total };
  }

  private async assertCompanyActive(
    manager: EntityManager,
    id: string,
    lock = false,
  ) {
    const company = await manager.findOne(Company, {
      where: { id },
      ...(lock && { lock: { mode: 'for_no_key_update' as const } }),
    });
    if (!company?.isActive)
      throw new ConflictException('Şirket pasif.', {
        errorCode: ErrorCode.COMPANY_INACTIVE,
      });
  }

  private async openTicket(
    manager: EntityManager,
    where: FindOptionsWhere<Ticket>,
    lock = false,
  ) {
    const ticket = await manager.findOne(Ticket, {
      where,
      ...(lock && { lock: { mode: 'pessimistic_write' as const } }),
    });
    if (!ticket) throw notFound();
    if (ticket.status === TicketStatus.CLOSED) {
      throw new ConflictException('Kapatılmış ticket’a mesaj gönderilemez.', {
        errorCode: ErrorCode.TICKET_CLOSED,
      });
    }
    return ticket;
  }

  /** Engel hem ticket adresine hem güncel müşteri adresine bakar. */
  private async requesterEmail(
    manager: EntityManager,
    auth: RequesterContext,
    ticket: Ticket,
  ): Promise<string> {
    const customer = ticket.customerId
      ? await manager.findOneBy(Customer, {
          id: ticket.customerId,
          companyId: ticket.companyId,
        })
      : null;
    if (customer && !customer.isActive) throw new ForbiddenException();
    // Adresi değiştirilen müşteri yeniden giriş yaparak doğrulamalıdır.
    if (auth.type === 'customer' && !customer?.emailVerifiedAt) {
      throw new ForbiddenException();
    }
    await this.blockedEmails.assertNotBlocked(
      manager,
      ticket.companyId,
      ticket.requesterEmail,
      ...(customer ? [customer.email] : []),
    );
    return auth.type === 'customer' ? customer!.email : ticket.requesterEmail;
  }

  private save(
    manager: EntityManager,
    { companyId, id }: Ticket,
    body: string,
    sender: Pick<TicketMessage, 'senderType'> & Partial<TicketMessage>,
  ) {
    return manager.save(TicketMessage, {
      companyId,
      ticketId: id,
      senderUserId: null,
      senderEmail: null,
      ...sender,
      body,
    });
  }

  /** Trigger, aynı transaction'daki müşteri mesajını şart koşar. */
  private async reopen(
    manager: EntityManager,
    { id, companyId }: Ticket,
    email: string,
  ) {
    await manager.update(
      Ticket,
      { id, companyId },
      { status: TicketStatus.OPEN, resolvedAt: null, autoCloseAt: null },
    );
    await manager.insert(TicketStatusHistory, {
      companyId,
      ticketId: id,
      previousStatus: TicketStatus.RESOLVED,
      newStatus: TicketStatus.OPEN,
      actorType: StatusChangeActorType.CUSTOMER,
      changedByEmail: email,
    });
  }

  private notify(
    manager: EntityManager,
    { id, companyId }: Ticket,
    recipientEmail: string,
  ) {
    return this.notifications.enqueue(manager, {
      companyId,
      ticketId: id,
      type: NotificationType.NEW_MESSAGE,
      recipientEmail,
    });
  }

  private async users(
    manager: EntityManager,
    companyId: string,
    messages: TicketMessage[],
  ) {
    const ids = messages.flatMap((m) => m.senderUserId ?? []);
    const found = ids.length
      ? await manager.findBy(User, { companyId, id: In(ids) })
      : [];
    return new Map(found.map((u) => [u.id, u.fullName]));
  }
}
