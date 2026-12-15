import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import { DataSource, In } from 'typeorm';
import { Company } from '../../company/entities/company.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { BlockedEmail } from '../../customer/entities/blocked-email.entity.js';
import { Ticket } from '../../ticket/entities/ticket.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { EmailNotification } from '../entities/email-notification.entity.js';
import { NotificationStatus } from '../enums/notification-status.enum.js';
import { NotificationType } from '../enums/notification-type.enum.js';
import { VerificationPurpose } from '../enums/verification-purpose.enum.js';
import {
  MAIL_TRANSPORT,
  type MailTransport,
  redactMailError,
} from '../mail/mail-transport.js';
import {
  accountEmailChangeEmail,
  accountSetupEmail,
  customerMessageEmail,
  emailChangeEmail,
  loginEmail,
  newMessageEmail,
  passwordResetEmail,
  type RequesterTarget,
  statusChangedEmail,
  ticketAccessEmail,
  ticketAssignedEmail,
  ticketCreatedEmail,
  ticketUnassignedEmail,
  ticketVerificationEmail,
} from '../mail/templates.js';
import { TOKEN_TTL_MS, TokenScope, TokenService } from './token.service.js';
import { TicketStatus } from '../../ticket/enums/ticket-status.enum.js';
import { Account } from '../../security/entities/account.entity.js';

export const MAX_ATTEMPTS = 5;
const BACKOFF_MINUTES = [1, 5, 15, 60];
const LEASE_MS = 60_000;
const BATCH_SIZE = 10;
/** Öncelikli kuyruk dolu olsa da her turda diğerlerine ayrılan yer. */
const RESERVED_SLOTS = 2;

interface MailContext {
  /** Yalnızca hesap e-postalarında null. */
  companyId: string | null;
  /** Ticket'a bağlı bildirimlerde dolu (chk_email_notifications_ticket). */
  ticketId: string | null;
  /** Yalnızca talep sahibine giden token'sız bildirimlerde. */
  target?: RequesterTarget;
}

const ticketRef = ({ companyId, ticketId }: MailContext) => ({
  companyId: companyId!,
  ticketId: ticketId!,
});

// Yalnızca burada tanımlı tipler işlenir (REGISTRATION_VERIFICATION henüz
// üretilmiyor). Her turda token'lı giriş/doğrulama e-postaları önce alınır;
// diğer bildirimler bekliyorsa onlara en az RESERVED_SLOTS yer kalır, boş kalan
// yerleri öncelikli kayıtlar doldurur.
// Teslim en az bir kezdir: gönderimden sonra çökme mükerrer e-posta doğurabilir.
const HANDLERS = {
  [NotificationType.STAFF_LOGIN]: {
    purpose: VerificationPurpose.STAFF_LOGIN,
    mail: (to: string, url: string, token: string) =>
      loginEmail(to, url, 'staff', token),
  },
  [NotificationType.CUSTOMER_LOGIN]: {
    purpose: VerificationPurpose.CUSTOMER_LOGIN,
    mail: (to: string, url: string, token: string) =>
      loginEmail(to, url, 'customer', token),
  },
  [NotificationType.TICKET_ACCESS_LINK]: {
    purpose: VerificationPurpose.TICKET_ACCESS,
    mail: (to: string, url: string, token: string, context: MailContext) =>
      ticketAccessEmail(to, url, token, context.ticketId!),
  },
  [NotificationType.TICKET_VERIFICATION]: {
    purpose: VerificationPurpose.TICKET_CREATION,
    mail: (to: string, url: string, token: string, context: MailContext) =>
      ticketVerificationEmail(to, url, token, context.companyId!),
  },
  [NotificationType.ACCOUNT_SETUP]: {
    purpose: VerificationPurpose.ACCOUNT_SETUP,
    mail: accountSetupEmail,
  },
  [NotificationType.PASSWORD_RESET]: {
    purpose: VerificationPurpose.PASSWORD_RESET,
    mail: passwordResetEmail,
  },
  [NotificationType.ACCOUNT_EMAIL_CHANGE]: {
    purpose: VerificationPurpose.ACCOUNT_EMAIL_CHANGE,
    mail: accountEmailChangeEmail,
  },
  [NotificationType.EMAIL_CHANGE]: {
    purpose: VerificationPurpose.EMAIL_CHANGE,
    mail: emailChangeEmail,
  },
  // Token taşımayan bildirimler.
  [NotificationType.TICKET_CREATED]: {
    purpose: null,
    mail: (to: string, url: string, _token: string, context: MailContext) =>
      ticketCreatedEmail(to, url, context.target),
  },
  [NotificationType.NEW_MESSAGE]: {
    purpose: null,
    mail: (to: string, url: string, _token: string, context: MailContext) =>
      newMessageEmail(to, url, context.target),
  },
  [NotificationType.STATUS_CHANGED]: {
    purpose: null,
    mail: (to: string, url: string, _token: string, context: MailContext) =>
      statusChangedEmail(to, url, context.target),
  },
  [NotificationType.TICKET_ASSIGNED]: {
    purpose: null,
    mail: (to: string, url: string, _token: string, context: MailContext) =>
      ticketAssignedEmail(to, url, ticketRef(context)),
  },
  [NotificationType.TICKET_UNASSIGNED]: {
    purpose: null,
    mail: (to: string, url: string, _token: string, context: MailContext) =>
      ticketUnassignedEmail(to, url, ticketRef(context)),
  },
} as const;

type HandledType = keyof typeof HANDLERS;

const TYPES = Object.keys(HANDLERS) as HandledType[];
/** Talep sahibine giden token'sız bildirimler. */
const REQUESTER_TYPES: readonly NotificationType[] = [
  NotificationType.TICKET_CREATED,
  NotificationType.NEW_MESSAGE,
  NotificationType.STATUS_CHANGED,
];
// Token taşıyanlar (giriş, doğrulama, erişim bağlantısı) süreli ve beklenen
// e-postalardır; atama ve diğer bilgilendirmelerden önce gider.
const URGENT_TYPES = TYPES.filter((type) => HANDLERS[type].purpose);
const NORMAL_TYPES = TYPES.filter((type) => !HANDLERS[type].purpose);

@Injectable()
export class OutboxWorker {
  private readonly logger = new Logger(OutboxWorker.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly tokens: TokenService,
    private readonly config: ConfigService,
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
  ) {}

  @Interval(5000)
  async tick(): Promise<void> {
    const disabled = this.config.get('OUTBOX_WORKER_ENABLED') === 'false';
    if (this.running || disabled) return;
    this.running = true;
    try {
      await this.processDue();
    } catch (error) {
      this.logger.error(`Outbox turu başarısız: ${(error as Error).name}`);
    } finally {
      this.running = false;
    }
  }

  async processDue(): Promise<void> {
    for (const notification of await this.claim()) {
      await this.deliver(notification);
    }
  }

  /** Kayıtları kilitleyip kiralar; gönderim transaction dışında yapılır. */
  private claim(): Promise<EmailNotification[]> {
    return this.dataSource.transaction(async (manager) => {
      const pick = async (
        types: HandledType[],
        limit: number,
        exclude: EmailNotification[] = [],
      ) => {
        if (limit <= 0) return [];
        const query = manager
          .createQueryBuilder(EmailNotification, 'n')
          .where('n.status = :status', { status: NotificationStatus.PENDING })
          .andWhere({ type: In(types) })
          .andWhere('(n.nextAttemptAt IS NULL OR n.nextAttemptAt <= now())');
        if (exclude.length) {
          query.andWhere('n.id NOT IN (:...ids)', {
            ids: exclude.map(({ id }) => id),
          });
        }
        return query
          .orderBy('n.createdAt')
          .limit(limit)
          .setLock('pessimistic_write')
          .setOnLocked('skip_locked')
          .getMany();
      };

      const urgentSlots = BATCH_SIZE - RESERVED_SLOTS;
      const urgent = await pick(URGENT_TYPES, urgentSlots);
      const normal = await pick(NORMAL_TYPES, BATCH_SIZE - urgent.length);
      // Diğerleri yer bıraktıysa kalan öncelikliler turu doldurur.
      const rest =
        urgent.length === urgentSlots
          ? await pick(
              URGENT_TYPES,
              BATCH_SIZE - urgent.length - normal.length,
              urgent,
            )
          : [];
      const due = [...urgent, ...rest, ...normal];
      for (const notification of due) {
        notification.attempts += 1;
        notification.nextAttemptAt = new Date(Date.now() + LEASE_MS);
      }
      return manager.save(due);
    });
  }

  /**
   * NEW_MESSAGE hem müşteriye hem atanan çalışana gider; alıcıdan ayırt edilir.
   * requester_email yalnızca adres değişikliği onayında değişir; aynı
   * transaction eski bekleyen kayıtları iptal edip yenisini yazar.
   */
  private async isStaffMessage({
    type,
    companyId,
    ticketId,
    recipientEmail,
  }: EmailNotification): Promise<boolean> {
    if (type !== NotificationType.NEW_MESSAGE) return false;
    return !(await this.dataSource.manager.existsBy(Ticket, {
      id: ticketId!,
      companyId: companyId!,
      requesterEmail: recipientEmail,
    }));
  }

  /** Kuyruğa alındıktan sonra değişen ve gönderimi engelleyen durumlar. */
  /**
   * Hesaba bağlı ticket'ta müşteri portalı, aksi halde misafir ticket sayfası
   * (oturum yoksa erişim bağlantısı isteme sayfasına yönlendirir). Kapalı
   * ticket için misafire bağlantı verilmez.
   */
  private async requesterTarget({
    type,
    companyId,
    ticketId,
  }: EmailNotification): Promise<RequesterTarget | undefined> {
    if (!REQUESTER_TYPES.includes(type) || !ticketId || !companyId) {
      return undefined;
    }
    const { manager } = this.dataSource;
    const ticket = await manager.findOne(Ticket, {
      select: { id: true, customerId: true, status: true },
      where: { id: ticketId, companyId },
    });
    if (!ticket) return undefined;
    const account =
      ticket.customerId !== null &&
      (await manager.existsBy(Customer, {
        id: ticket.customerId,
        companyId,
        isActive: true,
      }));
    if (account) return { account: 'customer', companyId, ticketId };
    return ticket.status === TicketStatus.CLOSED
      ? undefined
      : { account: 'guest', companyId, ticketId };
  }

  private async cancellation(
    notification: EmailNotification,
    staffMessage: boolean,
  ): Promise<string | null> {
    const { recipientEmail, type } = notification;
    const { manager } = this.dataSource;
    if (notification.companyId === null) {
      return this.staleAccountLink(notification);
    }
    const { companyId } = notification;
    const active = await manager.existsBy(Company, {
      id: companyId,
      isActive: true,
    });
    if (!active) return 'Gönderim iptal edildi: şirket pasif.';
    // Kayıt sahiplenildikten sonra iptal edilmiş olabilir (ör. adres değişimi).
    const pending = await manager.existsBy(EmailNotification, {
      id: notification.id,
      status: NotificationStatus.PENDING,
    });
    if (!pending) return 'Gönderim iptal edildi.';
    if (type === NotificationType.EMAIL_CHANGE) {
      const wanted = await manager.existsBy(Customer, {
        companyId,
        pendingEmail: recipientEmail,
        isActive: true,
      });
      return wanted ? null : 'Gönderim iptal edildi: istek güncel değil.';
    }
    if (
      staffMessage ||
      type === NotificationType.TICKET_ASSIGNED ||
      type === NotificationType.TICKET_UNASSIGNED
    ) {
      return this.staleAssignment(notification);
    }
    // Kuyrukta beklerken kapanan ticket için erişim bağlantısı işe yaramaz.
    if (
      type === NotificationType.TICKET_ACCESS_LINK &&
      (await manager.existsBy(Ticket, {
        id: notification.ticketId!,
        companyId,
        status: TicketStatus.CLOSED,
      }))
    ) {
      return 'Gönderim iptal edildi: ticket kapalı.';
    }
    // Engelli adres mevcut ticket'ına erişebilir; yalnızca yeni ticket açamaz.
    const blocked =
      type === NotificationType.TICKET_VERIFICATION &&
      (await manager.existsBy(BlockedEmail, {
        companyId,
        email: recipientEmail,
      }));
    return blocked ? 'Gönderim iptal edildi: adres engelli.' : null;
  }

  /** Kurulum yalnızca hesapsız adrese, sıfırlama yalnızca aktif hesaba. */
  private async staleAccountLink({
    id,
    type,
    accountId,
    recipientEmail: email,
  }: EmailNotification): Promise<string | null> {
    if (type === NotificationType.ACCOUNT_EMAIL_CHANGE) {
      const { manager } = this.dataSource;
      const wanted =
        (await manager.existsBy(Account, {
          id: accountId!,
          isActive: true,
        })) &&
        (await manager.existsBy(EmailNotification, {
          id,
          status: NotificationStatus.PENDING,
        }));
      return wanted ? null : 'Gönderim iptal edildi: istek güncel değil.';
    }
    const account = await this.dataSource.manager.findOneBy(Account, { email });
    const current =
      type === NotificationType.ACCOUNT_SETUP ? !account : account?.isActive;
    return current ? null : 'Gönderim iptal edildi: istek güncel değil.';
  }

  /**
   * Gönderimden hemen önceki son karar. Gönderim sırasında kilit tutulmaz
   * (şirketin tüm yazmaları e-posta sağlayıcısını beklerdi); bundan sonra
   * commit edilen bir devir, kendi "devredildi" bildirimiyle telafi edilir.
   */
  private async staleAssignment({
    id,
    companyId,
    ticketId,
    recipientEmail,
    type,
  }: EmailNotification): Promise<string | null> {
    const { manager } = this.dataSource;
    const employee = await manager.findOneBy(User, {
      companyId: companyId!,
      email: recipientEmail,
      role: UserRole.EMPLOYEE,
      isActive: true,
    });
    if (!employee) return 'Gönderim iptal edildi: alıcı aktif çalışan değil.';
    const holds = await manager.existsBy(Ticket, {
      id: ticketId!,
      companyId: companyId!,
      assigneeId: employee.id,
    });
    // En son: kayıt sahiplenildikten sonra atama transaction'ı iptal etmiş
    // olabilir (ör. A → B → A → B'de eski "atandı" kaydı).
    const pending = await manager.existsBy(EmailNotification, {
      id,
      status: NotificationStatus.PENDING,
    });
    // "Devredildi" dışındaki çalışan bildirimleri ticket'ı elinde tutana gider.
    const current = holds === (type !== NotificationType.TICKET_UNASSIGNED);
    return pending && current ? null : 'Gönderim iptal edildi: atama değişti.';
  }

  /**
   * Adres değişikliğinde token yalnızca kayıt hâlâ bekliyorsa ve satır kilidi
   * altında üretilir. Yeni istek aynı satırı iptal edip sonra token'ları
   * düşürdüğü için ya bu token'ı görür ya da bu token hiç üretilmez.
   */
  private issueToken({ id, type }: EmailNotification, scope: TokenScope) {
    if (
      type !== NotificationType.EMAIL_CHANGE &&
      type !== NotificationType.ACCOUNT_EMAIL_CHANGE
    ) {
      return this.tokens.issue(this.dataSource.manager, scope);
    }
    return this.dataSource.transaction(async (manager) => {
      const pending = await manager.findOne(EmailNotification, {
        where: { id, status: NotificationStatus.PENDING },
        lock: { mode: 'pessimistic_write' },
      });
      return pending ? this.tokens.issue(manager, scope) : null;
    });
  }

  private async deliver(notification: EmailNotification): Promise<void> {
    const { purpose, mail } = HANDLERS[notification.type as HandledType];
    const scope = purpose && {
      companyId: notification.companyId,
      email: notification.recipientEmail,
      purpose,
      ticketId: notification.ticketId,
      accountId: notification.accountId,
      target: notification.target,
    };
    const repository = this.dataSource.getRepository(EmailNotification);
    // İptal edilmiş kayıt sonradan diriltilmez.
    const stillPending = {
      id: notification.id,
      status: NotificationStatus.PENDING,
    };

    // İstek token süresinden eskiyse artık gönderilmez.
    const age = Date.now() - notification.createdAt.getTime();
    if (purpose && age > TOKEN_TTL_MS[purpose]) {
      await repository.update(stillPending, {
        status: NotificationStatus.FAILED,
        nextAttemptAt: null,
        lastError: 'İstek zaman aşımına uğradı.',
      });
      return;
    }

    let raw: string | undefined;
    try {
      const staffMessage = await this.isStaffMessage(notification);
      const cancelled = await this.cancellation(notification, staffMessage);
      if (cancelled) {
        await repository.update(stillPending, {
          status: NotificationStatus.FAILED,
          nextAttemptAt: null,
          lastError: cancelled,
        });
        return;
      }
      const token = scope && (await this.issueToken(notification, scope));
      // Kayıt bu arada iptal edilmiş: ne token üretilir ne gönderilir.
      if (scope && !token) return;
      raw = token?.raw;
      const appUrl =
        this.config.get<string>('APP_URL') ?? 'http://localhost:3000';
      const template: typeof mail = staffMessage
        ? (to, url, _token, context) =>
            customerMessageEmail(to, url, ticketRef(context))
        : mail;
      const context: MailContext = {
        companyId: notification.companyId,
        ticketId: notification.ticketId,
        target: staffMessage
          ? undefined
          : await this.requesterTarget(notification),
      };
      // Token taşıyan içerik her denemede değiştiği için anahtar verilmez.
      await this.transport.send(
        template(notification.recipientEmail, appUrl, raw ?? '', context),
        purpose ? undefined : notification.id,
      );
      await this.dataSource.transaction(async (manager) => {
        await manager.update(EmailNotification, notification.id, {
          status: NotificationStatus.SENT,
          sentAt: new Date(),
          nextAttemptAt: null,
          lastError: null,
        });
        if (scope && token) {
          await this.tokens.expireOlder(manager, token.id, scope);
        }
      });
    } catch (error) {
      const message = (error as Error).message;
      const final = notification.attempts >= MAX_ATTEMPTS;
      const delay = BACKOFF_MINUTES[notification.attempts - 1] ?? 60;
      await repository.update(stillPending, {
        status: final ? NotificationStatus.FAILED : NotificationStatus.PENDING,
        nextAttemptAt: final ? null : new Date(Date.now() + delay * 60_000),
        lastError: (raw ? message.replaceAll(raw, '[token]') : message).slice(
          0,
          500,
        ),
      });
      this.logger.warn(
        `E-posta gönderilemedi (deneme ${notification.attempts}): ${redactMailError(message, raw)}`,
      );
    }
  }
}
