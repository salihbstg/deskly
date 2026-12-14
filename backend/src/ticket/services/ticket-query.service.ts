import { Injectable, NotFoundException } from '@nestjs/common';
import { Brackets, DataSource, EntityManager, In } from 'typeorm';
import { paginate, PaginationQueryDto } from '../../common/pagination.js';
import type { RequesterContext } from '../../security/auth.types.js';
import { customerTicketsWhere } from '../../security/requester-scope.js';
import { ticketView } from './ticket-view.js';
import { Category } from '../../category/entities/category.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { User } from '../../user/entities/user.entity.js';
import {
  ListTicketsQueryDto,
  UNASSIGNED,
} from '../dto/list-tickets.query.dto.js';
import { AttachmentService } from '../attachments/attachment.service.js';
import { TicketAssignmentHistory } from '../entities/ticket-assignment-history.entity.js';
import { TicketMessage } from '../entities/ticket-message.entity.js';
import { TicketStatusHistory } from '../entities/ticket-status-history.entity.js';
import { Ticket } from '../entities/ticket.entity.js';

const unique = (ids: Array<string | null>) => [
  ...new Set(ids.filter((id): id is string => id !== null)),
];

/** LIKE/ILIKE joker karakterleri düz metin olarak aranır. */
const contains = (value: string) => `%${value.replace(/[\\%_]/g, '\\$&')}%`;

/**
 * Türkçe büyük/küçük harf eşleştirmesi: I→ı ve İ→i çevrildikten sonra lower().
 * E-postaya uygulanmaz; adresler dil bağımsız küçük harfle saklanır.
 */
const turkishLower = (sql: string) => `lower(translate(${sql}, 'Iİ', 'ıi'))`;

/** Ticket okumaları; ilişkili her sorgu da companyId ile sınırlanır. */
@Injectable()
export class TicketQueryService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly attachments: AttachmentService,
  ) {}

  async findAll(companyId: string, query: ListTicketsQueryDto) {
    const { status, categoryId, assigneeId, page, limit } = query;
    const { ticketId, customerId, email, subject } = query;
    const { createdFrom, createdTo } = query;
    const { manager } = this.dataSource;
    // Şirket koşulu her zaman en dışta ve AND ile bağlıdır.
    const search = manager
      .createQueryBuilder(Ticket, 't')
      .where('t.companyId = :companyId', { companyId });
    if (ticketId) search.andWhere('t.id = :ticketId', { ticketId });
    if (status) search.andWhere('t.status = :status', { status });
    if (categoryId) {
      search.andWhere('t.categoryId = :categoryId', { categoryId });
    }
    if (assigneeId === UNASSIGNED) {
      search.andWhere('t.assigneeId IS NULL');
    } else if (assigneeId) {
      search.andWhere('t.assigneeId = :assigneeId', { assigneeId });
    }
    if (customerId) {
      search.andWhere('t.customerId = :customerId', { customerId });
    }
    if (subject) {
      search.andWhere(
        `${turkishLower('t.subject')} LIKE ${turkishLower(':subject')}`,
        { subject: contains(subject) },
      );
    }
    if (createdFrom) {
      search.andWhere('t.createdAt >= :createdFrom', { createdFrom });
    }
    if (createdTo) search.andWhere('t.createdAt < :createdTo', { createdTo });
    if (email) {
      // Ticket'taki adres açılış anınındır; müşterininki sonradan değişebilir.
      search.andWhere(
        new Brackets((either) =>
          either
            .where('t.requesterEmail LIKE :email', { email: contains(email) })
            .orWhere(
              `EXISTS (SELECT 1 FROM customers c
                       WHERE c.company_id = :companyId
                         AND c.company_id = t.company_id
                         AND c.id = t.customer_id
                         AND c.email LIKE :email)`,
            ),
        ),
      );
    }
    const [tickets, total] = await search
      .orderBy('t.createdAt', 'DESC')
      .addOrderBy('t.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();
    const categories = await this.categories(
      manager,
      companyId,
      tickets.map((t) => t.categoryId),
    );
    const users = await this.users(
      manager,
      companyId,
      tickets.map((t) => t.assigneeId),
    );
    const data = tickets.map((t) => ({
      id: t.id,
      subject: t.subject,
      status: t.status,
      category: categories.get(t.categoryId)!,
      requesterEmail: t.requesterEmail,
      assignee: this.person(users, t.assigneeId),
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    }));
    return paginate(data, total, query);
  }

  /** Müşterinin kendi ticket'ları; personel bilgisi dönmez. */
  async findMine(
    auth: Extract<RequesterContext, { type: 'customer' }>,
    query: PaginationQueryDto,
  ) {
    const { page, limit } = query;
    const [tickets, total] = await this.dataSource.manager.findAndCount(
      Ticket,
      {
        where: customerTicketsWhere(auth),
        order: { createdAt: 'DESC', id: 'ASC' },
        skip: (page - 1) * limit,
        take: limit,
      },
    );
    return paginate(tickets.map(ticketView), total, query);
  }

  /** Ticket ve geçmişleri aynı anlık görüntüden okunur. */
  findOne(companyId: string, id: string) {
    return this.dataSource.transaction('REPEATABLE READ', async (manager) => {
      const ticket = await manager.findOneBy(Ticket, { id, companyId });
      if (!ticket) throw new NotFoundException('Ticket bulunamadı.');

      const scope = { companyId, ticketId: ticket.id };
      const order = { createdAt: 'ASC', id: 'ASC' } as const;
      const messages = await manager.find(TicketMessage, {
        where: scope,
        order,
      });
      const assignments = await manager.find(TicketAssignmentHistory, {
        where: scope,
        order,
      });
      const statuses = await manager.find(TicketStatusHistory, {
        where: scope,
        order,
      });
      const attached = await this.attachments.byMessage(
        manager,
        companyId,
        messages.map((m) => m.id),
      );
      const users = await this.users(manager, companyId, [
        ticket.assigneeId,
        ...messages.map((m) => m.senderUserId),
        ...assignments.flatMap((a) => [
          a.previousAssigneeId,
          a.newAssigneeId,
          a.assignedByUserId,
        ]),
        ...statuses.map((s) => s.changedByUserId),
      ]);
      const categories = await this.categories(manager, companyId, [
        ticket.categoryId,
      ]);
      const customer = ticket.customerId
        ? await manager.findOneBy(Customer, {
            id: ticket.customerId,
            companyId,
          })
        : null;

      return {
        id: ticket.id,
        subject: ticket.subject,
        status: ticket.status,
        category: categories.get(ticket.categoryId)!,
        requester: {
          email: ticket.requesterEmail,
          customerId: ticket.customerId,
          fullName: customer?.fullName ?? null,
        },
        assignee: this.person(users, ticket.assigneeId),
        messages: messages.map((m) => ({
          id: m.id,
          senderType: m.senderType,
          senderEmail: m.senderEmail,
          sender: this.person(users, m.senderUserId),
          body: m.body,
          attachments: attached.get(m.id) ?? [],
          createdAt: m.createdAt,
        })),
        assignmentHistory: assignments.map((a) => ({
          previousAssignee: this.person(users, a.previousAssigneeId),
          newAssignee: this.person(users, a.newAssigneeId),
          assignedBy: this.person(users, a.assignedByUserId),
          method: a.method,
          reason: a.reason,
          createdAt: a.createdAt,
        })),
        statusHistory: statuses.map((s) => ({
          previousStatus: s.previousStatus,
          newStatus: s.newStatus,
          actorType: s.actorType,
          changedBy: this.person(users, s.changedByUserId),
          changedByEmail: s.changedByEmail,
          createdAt: s.createdAt,
        })),
        resolvedAt: ticket.resolvedAt,
        autoCloseAt: ticket.autoCloseAt,
        closedAt: ticket.closedAt,
        createdAt: ticket.createdAt,
        updatedAt: ticket.updatedAt,
      };
    });
  }

  private async categories(
    manager: EntityManager,
    companyId: string,
    ids: string[],
  ) {
    const found = ids.length
      ? await manager.findBy(Category, { companyId, id: In(unique(ids)) })
      : [];
    return new Map(
      found.map((c) => [
        c.id,
        { id: c.id, name: c.name, isActive: c.isActive },
      ]),
    );
  }

  private async users(
    manager: EntityManager,
    companyId: string,
    ids: Array<string | null>,
  ) {
    const wanted = unique(ids);
    const found = wanted.length
      ? await manager.findBy(User, { companyId, id: In(wanted) })
      : [];
    return new Map(
      found.map((u) => [u.id, { id: u.id, fullName: u.fullName }]),
    );
  }

  private person(
    users: Map<string, { id: string; fullName: string }>,
    id: string | null,
  ) {
    return (id && users.get(id)) || null;
  }
}
