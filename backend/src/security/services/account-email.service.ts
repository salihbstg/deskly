import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource, EntityManager, In, QueryFailedError } from 'typeorm';
import { ErrorCode } from '../../common/errors/error-code.js';
import { RateLimitService } from '../../common/rate-limit.js';
import { Company } from '../../company/entities/company.entity.js';
import { BlockedEmail } from '../../customer/entities/blocked-email.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { EmailChangeService } from '../../customer/services/email-change.service.js';
import { EmailNotification } from '../../email/entities/email-notification.entity.js';
import { NotificationStatus } from '../../email/enums/notification-status.enum.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { VerificationPurpose } from '../../email/enums/verification-purpose.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { TokenService } from '../../email/services/token.service.js';
import { User } from '../../user/entities/user.entity.js';
import { Account } from '../entities/account.entity.js';
import { verifyPassword } from '../password.js';
import { revokeStaffSessions } from '../session-revocation.js';
import { SessionService } from './session.service.js';

const invalidLink = () =>
  new UnauthorizedException('Bağlantı geçersiz veya süresi dolmuş.', {
    errorCode: ErrorCode.VERIFICATION_LINK_INVALID,
  });
const conflict = (message: string) =>
  new ConflictException(message, {
    errorCode: ErrorCode.EMAIL_CHANGE_CONFLICT,
  });

/**
 * Hesabın adresi, yeni adres doğrulanınca bağlı tüm üyeliklerle birlikte tek
 * transaction'da değişir. Bir şirkette çakışma varsa hiçbiri değişmez.
 */
@Injectable()
export class AccountEmailService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly tokens: TokenService,
    private readonly notifications: NotificationService,
    private readonly rateLimit: RateLimitService,
    private readonly sessions: SessionService,
    private readonly customerEmails: EmailChangeService,
  ) {}

  async request(
    accountId: string,
    password: string,
    email: string,
  ): Promise<void> {
    this.rateLimit.hit(`account-email:${accountId}`, 5, 15 * 60);
    const account = await this.dataSource.manager.findOneByOrFail(Account, {
      id: accountId,
    });
    if (!(await verifyPassword(password, account.passwordHash))) {
      // 401 istemcide oturum düşmesi sayılır.
      throw new ForbiddenException('Parola hatalı.', {
        errorCode: ErrorCode.INVALID_CREDENTIALS,
      });
    }
    if (email === account.email) {
      throw new BadRequestException('Bu zaten mevcut adresiniz.');
    }
    // Adreste başka hesap olup olmadığı ancak adres kanıtlanınca söylenir.
    await this.dataSource.transaction(async (manager) => {
      await manager.findOne(Account, {
        where: { id: accountId },
        lock: { mode: 'for_no_key_update' },
      });
      // Önceki istek geçersizleşir: önce kayıtlar, sonra token'lar.
      await manager.update(
        EmailNotification,
        { accountId, status: NotificationStatus.PENDING },
        {
          status: NotificationStatus.FAILED,
          nextAttemptAt: null,
          lastError: 'Gönderim iptal edildi: istek güncel değil.',
        },
      );
      await this.tokens.expireAccountChange(manager, accountId);
      await this.notifications.enqueue(manager, {
        companyId: null,
        type: NotificationType.ACCOUNT_EMAIL_CHANGE,
        recipientEmail: email,
        ticketId: null,
        accountId,
      });
    });
  }

  /**
   * Dönen listedeki şirketlerde adres engellidir: oradaki kayıt ve engel aynen
   * kalır, yalnızca hesapla bağı kalkar (engel yeni adrese taşınmaz).
   */
  async confirm(rawToken: string): Promise<{ detachedCompanies: string[] }> {
    return this.dataSource
      .transaction(async (manager) => {
        const purpose = VerificationPurpose.ACCOUNT_EMAIL_CHANGE;
        const found = await this.tokens.peek(manager, rawToken, purpose);
        if (!found?.accountId) throw invalidLink();
        const accountId = found.accountId;

        // Kilit sırası: şirketler (id sırasıyla) → hesap → üyelik.
        const companies = new Map<string, Company>();
        for (const id of await this.companyIds(manager, accountId)) {
          const company = await manager.findOneOrFail(Company, {
            where: { id },
            lock: { mode: 'for_no_key_update' },
          });
          companies.set(id, company);
        }
        const account = await manager.findOne(Account, {
          where: { id: accountId, isActive: true },
          lock: { mode: 'pessimistic_write' },
        });
        if (!account) throw invalidLink();
        if (!(await this.tokens.consume(manager, rawToken, purpose))) {
          throw invalidLink();
        }
        const current = await this.companyIds(manager, accountId);
        if (current.some((id) => !companies.has(id))) {
          throw conflict('Üyelikleriniz değişti; bağlantıyı yeniden açın.');
        }

        const { email } = found;
        const oldEmail = account.email;
        if (await manager.existsBy(Account, { email })) {
          throw conflict('Bu adresle başka bir hesap var.');
        }
        // Personel önce: müşteri taşıması eski adresin bekleyen e-postalarını
        // iptal eder.
        for (const user of await manager.findBy(User, { accountId })) {
          await this.moveStaff(manager, user, email, companies);
        }
        const detached: string[] = [];
        for (const customer of await manager.find(Customer, {
          where: { accountId },
          order: { companyId: 'ASC' },
          lock: { mode: 'pessimistic_write' },
        })) {
          const { companyId, id } = customer;
          const { name } = companies.get(companyId)!;
          const blocked = await manager.existsBy(BlockedEmail, {
            companyId,
            email: In([oldEmail, email]),
          });
          if (blocked) {
            await manager.update(Customer, id, { accountId: null });
            detached.push(name);
            continue;
          }
          await this.customerEmails.cancel(manager, customer);
          try {
            await this.customerEmails.apply(manager, customer, email, {
              unlink: false,
            });
          } catch (error) {
            if (!(error instanceof ConflictException)) throw error;
            throw conflict(`${name}: ${error.message}`);
          }
        }

        await manager.update(Account, accountId, { email });
        await this.sessions.revokeAccount(manager, accountId, 'EMAIL_CHANGE');
        await this.tokens.expireAll(
          manager,
          null,
          [oldEmail],
          [VerificationPurpose.PASSWORD_RESET],
        );
        return { detachedCompanies: detached.sort() };
      })
      .catch((error: unknown) => {
        // Eşzamanlı kayıt: ön denetimden sonra adres alınmış.
        if (
          error instanceof QueryFailedError &&
          (error.driverError as { code?: string }).code === '23505'
        ) {
          throw conflict('Bu adres kullanımda; hiçbir üyelik değişmedi.');
        }
        throw error;
      });
  }

  private async companyIds(manager: EntityManager, accountId: string) {
    const rows: { company_id: string }[] = await manager.query(
      `SELECT company_id FROM users WHERE account_id = $1
       UNION SELECT company_id FROM customers WHERE account_id = $1
       ORDER BY company_id`,
      [accountId],
    );
    return rows.map((r) => r.company_id);
  }

  private async moveStaff(
    manager: EntityManager,
    { id, companyId, email: oldEmail }: User,
    email: string,
    companies: Map<string, Company>,
  ) {
    if (await manager.existsBy(User, { companyId, email })) {
      const { name } = companies.get(companyId)!;
      throw conflict(`${name}: bu adres şirkette zaten kayıtlı.`);
    }
    await manager.update(User, id, { email });
    await revokeStaffSessions(manager, companyId, id);
    await this.tokens.expireAll(
      manager,
      companyId,
      [oldEmail],
      [VerificationPurpose.STAFF_LOGIN],
    );
    // Bekleyen çalışan bildirimleri yeni adrese gider.
    await manager.query(
      `UPDATE email_notifications n SET recipient_email = $3, updated_at = now()
       WHERE n.company_id = $1 AND n.recipient_email = $2 AND n.status = 'PENDING'
         AND (n.type IN ('TICKET_ASSIGNED', 'TICKET_UNASSIGNED') OR
           (n.type = 'NEW_MESSAGE' AND NOT EXISTS (SELECT 1 FROM tickets t
              WHERE t.id = n.ticket_id AND t.requester_email = $2)))`,
      [companyId, oldEmail, email],
    );
  }
}
