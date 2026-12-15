import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import { ErrorCode } from '../../common/errors/error-code.js';
import { conflictOnDuplicate } from '../../common/unique-violation.js';
import { Company } from '../../company/entities/company.entity.js';
import { EmailNotification } from '../../email/entities/email-notification.entity.js';
import { NotificationStatus } from '../../email/enums/notification-status.enum.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { VerificationPurpose } from '../../email/enums/verification-purpose.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { TokenService } from '../../email/services/token.service.js';
import { Ticket } from '../../ticket/entities/ticket.entity.js';
import { TicketStatus } from '../../ticket/enums/ticket-status.enum.js';
import { Customer } from '../entities/customer.entity.js';
import { BlockedEmail } from '../entities/blocked-email.entity.js';

const DUPLICATE = 'Bu e-posta ile kayıtlı bir müşteri zaten var.';
/** Müşteriye veya misafire giden bildirimler; personel atamaları dışarıdadır. */
const REQUESTER_TYPES = [
  NotificationType.TICKET_ACCESS_LINK,
  NotificationType.TICKET_CREATED,
  NotificationType.NEW_MESSAGE,
  NotificationType.STATUS_CHANGED,
  NotificationType.CUSTOMER_LOGIN,
  NotificationType.TICKET_VERIFICATION,
];

const invalidLink = () =>
  new UnauthorizedException('Bağlantı geçersiz veya süresi dolmuş.', {
    errorCode: ErrorCode.VERIFICATION_LINK_INVALID,
  });

/**
 * Müşteri adresi, yeni adres doğrulanmadan değişmez. Yazan her yol önce şirket,
 * sonra müşteri, sonra ticket satırını kilitler.
 */
@Injectable()
export class EmailChangeService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly tokens: TokenService,
    private readonly notifications: NotificationService,
  ) {}

  /** Çağıran şirket ve müşteri satırını kilitlemiş olmalı, sonra kaydetmeli. */
  async request(manager: EntityManager, customer: Customer, email: string) {
    await this.assertAllowed(manager, customer, email);
    // Aynı adrese yinelenen istek de öncekinin bağlantısını hemen düşürür.
    await this.cancel(manager, customer);
    customer.pendingEmail = email;
    await this.notifications.enqueue(manager, {
      companyId: customer.companyId,
      type: NotificationType.EMAIL_CHANGE,
      recipientEmail: email,
      ticketId: null,
    });
  }

  /** Bekleyen isteği, bağlantısını ve gönderilmemiş e-postasını geçersiz kılar. */
  async cancel(manager: EntityManager, customer: Customer): Promise<void> {
    const { companyId, pendingEmail } = customer;
    if (!pendingEmail) return;
    await manager.update(
      EmailNotification,
      {
        companyId,
        type: NotificationType.EMAIL_CHANGE,
        recipientEmail: pendingEmail,
        status: NotificationStatus.PENDING,
      },
      {
        status: NotificationStatus.FAILED,
        nextAttemptAt: null,
        lastError: 'Gönderim iptal edildi: istek güncel değil.',
      },
    );
    await this.tokens.expireAll(
      manager,
      companyId,
      [pendingEmail],
      [VerificationPurpose.EMAIL_CHANGE],
    );
    customer.pendingEmail = null;
  }

  /** Token tüketimi dahil her şey tek transaction'dadır. */
  async confirm(rawToken: string): Promise<void> {
    await this.dataSource
      .transaction(async (manager) => {
        const peeked = await this.tokens.peek(
          manager,
          rawToken,
          VerificationPurpose.EMAIL_CHANGE,
        );
        if (!peeked) throw invalidLink();
        const company = await manager.findOne(Company, {
          where: { id: peeked.companyId },
          lock: { mode: 'for_no_key_update' },
        });
        if (!company?.isActive) throw invalidLink();
        const token = await this.tokens.consume(
          manager,
          rawToken,
          VerificationPurpose.EMAIL_CHANGE,
        );
        if (!token) throw invalidLink();
        const { companyId, email } = token;
        const customer = await manager.findOne(Customer, {
          where: { companyId, pendingEmail: email },
          lock: { mode: 'pessimistic_write' },
        });
        if (!customer?.isActive) throw invalidLink();
        // Şirketin değiştirdiği adres artık kişinin hesabıyla kanıtlı değil.
        await this.apply(manager, customer, email, { unlink: true });
      })
      .catch(conflictOnDuplicate(DUPLICATE));
  }

  /**
   * Adresi ve açık ticket'ları taşır. Çağıran şirket ve müşteri satırını
   * kilitlemiş olmalı.
   */
  async apply(
    manager: EntityManager,
    customer: Customer,
    email: string,
    { unlink }: { unlink: boolean },
  ) {
    const { companyId, id } = customer;
    const open = await this.assertAllowed(manager, customer, email);
    const oldEmails = [
      ...new Set([customer.email, ...open.map((t) => t.requesterEmail)]),
    ];
    const openIds = open.map((t) => t.id);

    await manager.update(
      Customer,
      { id, companyId },
      {
        email,
        pendingEmail: null,
        emailVerifiedAt: new Date(),
        ...(unlink && { accountId: null, claimDeclinedAt: null }),
        sessionVersion: () => 'session_version + 1',
      },
    );
    // Ham SQL: kapalı ticket geçmişinin updated_at değeri değişmez.
    await manager.query(
      `UPDATE tickets SET access_version = access_version + 1
       WHERE company_id = $1 AND (customer_id = $2 OR requester_email = ANY($3))`,
      [companyId, id, oldEmails],
    );
    if (openIds.length) {
      await manager.update(
        Ticket,
        { companyId, id: In(openIds) },
        { requesterEmail: email, customerId: id },
      );
    }
    await this.tokens.expireAll(manager, companyId, oldEmails, [
      VerificationPurpose.CUSTOMER_LOGIN,
      VerificationPurpose.TICKET_ACCESS,
      VerificationPurpose.TICKET_CREATION,
    ]);
    await this.redirect(manager, companyId, oldEmails, email, openIds);
  }

  /**
   * Eski adrese bekleyen kayıtlar iptal edilir; açık ticket'larınkiler yeni
   * adrese yeni kayıt olarak yazılır (gönderim anahtarı da yenilenir).
   */
  private async redirect(
    manager: EntityManager,
    companyId: string,
    oldEmails: string[],
    email: string,
    openIds: string[],
  ) {
    const pending = await manager.find(EmailNotification, {
      where: {
        companyId,
        status: NotificationStatus.PENDING,
        type: In(REQUESTER_TYPES),
        recipientEmail: In(oldEmails),
      },
      lock: { mode: 'pessimistic_write' },
    });
    if (!pending.length) return;
    await manager.update(
      EmailNotification,
      { id: In(pending.map((n) => n.id)) },
      {
        status: NotificationStatus.FAILED,
        nextAttemptAt: null,
        lastError: 'Gönderim iptal edildi: adres değişti.',
      },
    );
    for (const { type, ticketId } of pending) {
      if (!ticketId || !openIds.includes(ticketId)) continue;
      await this.notifications.enqueue(manager, {
        companyId,
        type,
        ticketId,
        recipientEmail: email,
      });
    }
  }

  /**
   * İstekte ve onayda aynı kurallar. Adresle birlikte taşınacak açık ticket'ları
   * döndürür.
   */
  private async assertAllowed(
    manager: EntityManager,
    customer: Customer,
    email: string,
  ): Promise<Ticket[]> {
    const { companyId, id } = customer;
    const notClosed = Not(TicketStatus.CLOSED);
    const open = await manager.find(Ticket, {
      where: [
        { companyId, customerId: id, status: notClosed },
        {
          companyId,
          customerId: IsNull(),
          requesterEmail: customer.email,
          status: notClosed,
        },
      ],
      lock: { mode: 'pessimistic_write' },
    });

    const blocked = await manager.existsBy(
      BlockedEmail,
      [customer.email, email, ...open.map((t) => t.requesterEmail)].map(
        (address) => ({ companyId, email: address }),
      ),
    );
    if (blocked) {
      throw new ConflictException('Engelli müşterinin e-postası değişmez.', {
        errorCode: ErrorCode.CUSTOMER_BLOCKED,
      });
    }
    const others = { companyId, id: Not(id) };
    if (
      await manager.existsBy(Customer, [
        { ...others, email },
        { ...others, pendingEmail: email },
      ])
    ) {
      throw new ConflictException(DUPLICATE);
    }
    // Doğrulanmamış adresle açılmış misafir ticket'ı sahiplenilemez.
    if (!customer.emailVerifiedAt && open.some((t) => !t.customerId)) {
      throw new ConflictException(
        'Doğrulanmamış adresin misafir talebi açıkken e-posta değişmez.',
      );
    }
    const taken =
      open.length > 1 ||
      (await manager.existsBy(Ticket, {
        companyId,
        requesterEmail: email,
        status: notClosed,
        ...(open[0] && { id: Not(open[0].id) }),
      }));
    if (taken) {
      throw new ConflictException(
        'Açık talepler çakıştığı için e-posta değişmez.',
        { errorCode: ErrorCode.TICKET_ALREADY_ACTIVE },
      );
    }
    return open;
  }
}
