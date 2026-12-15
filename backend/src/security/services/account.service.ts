import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { ErrorCode } from '../../common/errors/error-code.js';
import { RateLimitService } from '../../common/rate-limit.js';
import { requestTag } from '../../common/request-context.js';
import type { LinkTarget } from '../../email/link-target.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { VerificationPurpose } from '../../email/enums/verification-purpose.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { TokenService } from '../../email/services/token.service.js';
import { AccountJwtPayload } from '../auth.types.js';
import { Account } from '../entities/account.entity.js';
import { hashPassword, verifyPassword } from '../password.js';
import { SessionService } from './session.service.js';

/** Hesap yokken de parola hesaplanır: yanıt süresi adresi ele vermez. */
const decoyHash = hashPassword('deskly-yok-hesap');

const invalidLink = () =>
  new UnauthorizedException('Bağlantı geçersiz veya süresi dolmuş.', {
    errorCode: ErrorCode.VERIFICATION_LINK_INVALID,
  });
const invalidCredentials = () =>
  new UnauthorizedException('E-posta veya parola hatalı.', {
    errorCode: ErrorCode.INVALID_CREDENTIALS,
  });

/**
 * Sistem genelindeki hesap: kurulum, giriş ve parola sıfırlama. Hesap oturumu
 * hiçbir şirket verisine erişim vermez.
 */
@Injectable()
export class AccountService {
  private readonly logger = new Logger(AccountService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
    private readonly tokens: TokenService,
    private readonly notifications: NotificationService,
    private readonly rateLimit: RateLimitService,
    private readonly sessions: SessionService,
  ) {}

  /** Yanıt hesabın varlığından bağımsızdır (bkz. AuthService.requestLogin). */
  requestSetup(email: string, target?: LinkTarget): void {
    this.rateLimit.hit(`account-setup:${email}`, 3, 15 * 60);
    this.inBackground(this.enqueueLink(email, true, target));
  }

  requestPasswordReset(email: string, target?: LinkTarget): void {
    this.rateLimit.hit(`account-reset:${email}`, 3, 15 * 60);
    this.inBackground(this.enqueueLink(email, false, target));
  }

  /**
   * Hesap varsa sıfırlama, yoksa (istenmişse) kurulum bağlantısı yazılır.
   * Pasif hesaba hiçbir şey gönderilmez.
   */
  async enqueueLink(
    email: string,
    allowSetup: boolean,
    target?: LinkTarget,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const account = await manager.findOneBy(Account, { email });
      if (account ? !account.isActive : !allowSetup) return;
      await this.notifications.enqueue(manager, {
        companyId: null,
        type: account
          ? NotificationType.PASSWORD_RESET
          : NotificationType.ACCOUNT_SETUP,
        recipientEmail: email,
        ticketId: null,
        target: target ?? null,
      });
    });
  }

  /** Adres sahipliği bağlantıyla kanıtlanır; hesap ancak burada oluşur. */
  async setup(token: string, password: string, userAgent?: string) {
    const passwordHash = await hashPassword(password);
    const opened = await this.dataSource
      .transaction(async (manager) => {
        const consumed = await this.tokens.consume(
          manager,
          token,
          VerificationPurpose.ACCOUNT_SETUP,
        );
        if (!consumed) return null;
        const { email, target } = consumed;
        if (await manager.existsBy(Account, { email })) return null;
        const account = await manager.save(Account, {
          email,
          passwordHash,
          emailVerifiedAt: new Date(),
        });
        // Adresin diğer kurulum bağlantıları artık işe yaramaz (hesap var).
        // Onları burada güncellemek eşzamanlı kurulumda kilitlenme yaratırdı.
        const session = await this.openSession(manager, account.id, userAgent);
        return { ...session, target };
      })
      // Aynı adresin iki bağlantısı aynı anda kullanıldı.
      .catch((error: unknown) => {
        if (isUniqueViolation(error)) return null;
        throw error;
      });
    if (!opened) throw invalidLink();
    return { ...(await this.respond(opened)), target: opened.target };
  }

  async login(email: string, password: string, userAgent?: string) {
    this.rateLimit.hit(`account-login:${email}`, 10, 15 * 60);
    const account = await this.dataSource.manager.findOneBy(Account, {
      email,
      isActive: true,
    });
    const matches = await verifyPassword(
      password,
      account?.passwordHash ?? (await decoyHash),
    );
    if (!account || !matches) throw invalidCredentials();

    const opened = await this.dataSource.transaction(async (manager) => {
      // Kilit eşzamanlı parola sıfırlamayla sıraya sokar: eski parolayla
      // açılan oturum sıfırlamanın iptalinden kaçamaz.
      const current = await manager.findOne(Account, {
        where: {
          id: account.id,
          passwordHash: account.passwordHash,
          isActive: true,
        },
        lock: { mode: 'pessimistic_read' },
      });
      return current && this.openSession(manager, current.id, userAgent);
    });
    if (!opened) throw invalidCredentials();
    return this.respond(opened);
  }

  /**
   * Parolayı değiştirir ve hesabın tüm oturumlarını kapatır. Bağlantı bir
   * ticket'a dönmek için istendiyse hedefi döndürür.
   */
  async resetPassword(
    token: string,
    password: string,
  ): Promise<LinkTarget | null> {
    const passwordHash = await hashPassword(password);
    const purpose = VerificationPurpose.PASSWORD_RESET;
    const done = await this.dataSource.transaction(async (manager) => {
      const found = await this.tokens.peek(manager, token, purpose);
      if (!found) return null;
      // Token'lardan önce hesap kilitlenir: eşzamanlı sıfırlamalar sıraya
      // girer, birbirinin token satırını bekleyip kilitlenmez.
      const account = await manager.findOne(Account, {
        where: { email: found.email, isActive: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!account) return null;
      if (!(await this.tokens.consume(manager, token, purpose))) return null;
      await manager.update(Account, { id: account.id }, { passwordHash });
      await this.sessions.revokeAccount(manager, account.id, 'PASSWORD_RESET');
      await this.tokens.expireAll(manager, null, [account.email], [purpose]);
      return { target: found.target ?? null };
    });
    if (!done) throw invalidLink();
    return done.target;
  }

  async profile(accountId: string) {
    const { email } = await this.dataSource.manager.findOneByOrFail(Account, {
      id: accountId,
    });
    return { type: 'ACCOUNT' as const, accountId, email };
  }

  private openSession(
    manager: EntityManager,
    accountId: string,
    userAgent?: string,
  ) {
    return this.sessions
      .create(manager, {
        type: 'account',
        companyId: null,
        subjectId: accountId,
        userAgent,
      })
      .then((session) => ({ accountId, ...session }));
  }

  private async respond({
    accountId,
    sid,
    refreshToken,
    maxAgeMs,
  }: {
    accountId: string;
    sid: string;
    refreshToken: string;
    maxAgeMs: number;
  }) {
    const payload: AccountJwtPayload = {
      sub: accountId,
      type: 'account',
      sid,
    };
    return {
      accessToken: await this.jwtService.signAsync(payload),
      refreshToken,
      maxAgeMs,
    };
  }

  private inBackground(work: Promise<void>): void {
    void work.catch((error: Error) =>
      this.logger.error(
        `Hesap bildirimi oluşturulamadı: ${error.name}${requestTag()}`,
      ),
    );
  }
}

const isUniqueViolation = (error: unknown) =>
  error instanceof QueryFailedError &&
  (error.driverError as { code?: string }).code === '23505';
