import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource, IsNull } from 'typeorm';
import { RateLimitService } from '../../common/rate-limit.js';
import { Company } from '../../company/entities/company.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { VerificationPurpose } from '../../email/enums/verification-purpose.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { TokenService } from '../../email/services/token.service.js';
import { User } from '../../user/entities/user.entity.js';
import { JwtPayload } from '../auth.types.js';
import { ErrorCode } from '../../common/errors/error-code.js';
import { requestTag } from '../../common/request-context.js';
import { SessionService } from './session.service.js';

export type AccountType = JwtPayload['type'];

const ACCOUNTS = {
  staff: {
    entity: User,
    purpose: VerificationPurpose.STAFF_LOGIN,
    notification: NotificationType.STAFF_LOGIN,
  },
  customer: {
    entity: Customer,
    purpose: VerificationPurpose.CUSTOMER_LOGIN,
    notification: NotificationType.CUSTOMER_LOGIN,
  },
} as const;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
    private readonly tokens: TokenService,
    private readonly notifications: NotificationService,
    private readonly rateLimit: RateLimitService,
    private readonly sessions: SessionService,
  ) {}

  /**
   * Yanıt hesabın varlığından bağımsız olmalıdır: sınır her adres için uygulanır,
   * hesap araması yanıttan sonra tamamlanır ve sonuç döndürülmez.
   */
  requestLogin(type: AccountType, companyId: string, email: string): void {
    this.rateLimit.hit(`login:${type}:${companyId}:${email}`, 3, 15 * 60);
    void this.enqueueLoginEmail(type, companyId, email).catch((error: Error) =>
      this.logger.error(
        `Giriş bildirimi oluşturulamadı: ${error.name}${requestTag()}`,
      ),
    );
  }

  async enqueueLoginEmail(
    type: AccountType,
    companyId: string,
    email: string,
  ): Promise<void> {
    const { entity, notification } = ACCOUNTS[type];
    await this.dataSource.transaction(async (manager) => {
      const where = { companyId, email, isActive: true };
      const exists =
        (await manager.existsBy(entity, where)) &&
        (await manager.existsBy(Company, { id: companyId, isActive: true }));
      if (exists) {
        await this.notifications.enqueue(manager, {
          companyId,
          type: notification,
          recipientEmail: email,
          ticketId: null,
        });
      }
    });
  }

  async createSession(type: AccountType, rawToken: string, userAgent?: string) {
    const { entity, purpose } = ACCOUNTS[type];
    const opened = await this.dataSource.transaction(async (manager) => {
      const token = await this.tokens.consume(manager, rawToken, purpose);
      if (!token) return null;
      const found = await manager.findOneBy<User | Customer>(entity, {
        companyId: token.companyId,
        email: token.email,
        isActive: true,
      });
      const companyActive = await manager.existsBy(Company, {
        id: token.companyId,
        isActive: true,
      });
      if (!companyActive || !found) return null;
      if (type === 'customer') {
        // Bağlantıyı kullanmak adresin sahipliğini kanıtlar; ilk zaman korunur.
        await manager.update(
          Customer,
          {
            id: found.id,
            companyId: found.companyId,
            emailVerifiedAt: IsNull(),
          },
          { emailVerifiedAt: new Date() },
        );
      }
      const session = await this.sessions.create(manager, {
        type,
        companyId: found.companyId,
        subjectId: found.id,
        version: 'sessionVersion' in found ? found.sessionVersion : 0,
        userAgent,
      });
      return { account: found, session };
    });
    if (!opened) {
      throw new UnauthorizedException('Bağlantı geçersiz veya süresi dolmuş.', {
        errorCode: ErrorCode.VERIFICATION_LINK_INVALID,
      });
    }

    const { account, session } = opened;
    const { sid, refreshToken, maxAgeMs } = session;
    const payload: JwtPayload = {
      sub: account.id,
      companyId: account.companyId,
      type,
      ...('sessionVersion' in account && { ver: account.sessionVersion }),
      sid,
    };
    return {
      accessToken: await this.jwtService.signAsync(payload),
      refreshToken,
      maxAgeMs,
    };
  }
}
