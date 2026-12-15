import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource, Not } from 'typeorm';
import { RateLimitService } from '../../common/rate-limit.js';
import { Company } from '../../company/entities/company.entity.js';
import { CustomerAccessMode } from '../../company/enums/customer_access_mode.js';
import { BlockedEmail } from '../../customer/entities/blocked-email.entity.js';
import { NotificationType } from '../../email/enums/notification-type.enum.js';
import { VerificationPurpose } from '../../email/enums/verification-purpose.enum.js';
import { NotificationService } from '../../email/services/notification.service.js';
import { TokenService } from '../../email/services/token.service.js';
import { Ticket } from '../../ticket/entities/ticket.entity.js';
import { TicketStatus } from '../../ticket/enums/ticket-status.enum.js';
import { GuestJwtPayload } from '../auth.types.js';
import { ErrorCode } from '../../common/errors/error-code.js';
import { requestTag } from '../../common/request-context.js';
import { SessionService } from './session.service.js';

/** Misafirin tek bir ticket'a parolasız erişimi. */
@Injectable()
export class TicketAccessService {
  private readonly logger = new Logger(TicketAccessService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
    private readonly tokens: TokenService,
    private readonly notifications: NotificationService,
    private readonly rateLimit: RateLimitService,
    private readonly sessions: SessionService,
  ) {}

  /** Yanıt, ticket'ın varlığından bağımsızdır (bkz. AuthService.requestLogin). */
  requestLink(companyId: string, email: string): void {
    this.rateLimit.hit(`ticket-access:${companyId}:${email}`, 3, 15 * 60);
    void this.enqueueLink(companyId, email).catch((error: Error) =>
      this.logger.error(
        `Erişim bildirimi oluşturulamadı: ${error.name}${requestTag()}`,
      ),
    );
  }

  /** Şirkette bir adresin en fazla bir kapanmamış ticket'ı vardır. */
  async enqueueLink(companyId: string, email: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // Kilit, adres değişikliği onayıyla sıraya sokar: eski adrese yeni
      // bağlantı yazılamaz.
      const company = await manager.findOne(Company, {
        where: { id: companyId },
        lock: { mode: 'for_no_key_update' },
      });
      if (!company?.isActive) return;
      const ticket = await manager.findOneBy(Ticket, {
        companyId,
        requesterEmail: email,
        status: Not(TicketStatus.CLOSED),
      });
      if (!ticket) return;
      await this.notifications.enqueue(manager, {
        companyId,
        type: NotificationType.TICKET_ACCESS_LINK,
        recipientEmail: email,
        ticketId: ticket.id,
      });
    });
  }

  /** Misafirin ticket açabilmesi için adres doğrulama bağlantısı. */
  requestVerification(companyId: string, email: string): void {
    this.rateLimit.hit(`ticket-verify:${companyId}:${email}`, 3, 15 * 60);
    void this.enqueueVerification(companyId, email).catch((error: Error) =>
      this.logger.error(
        `Doğrulama bildirimi oluşturulamadı: ${error.name}${requestTag()}`,
      ),
    );
  }

  /** Yalnızca OPEN modda ve engelli olmayan adrese gönderilir. */
  async enqueueVerification(companyId: string, email: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const open = await manager.existsBy(Company, {
        id: companyId,
        isActive: true,
        customerAccessMode: CustomerAccessMode.OPEN,
      });
      if (!open) return;
      if (await manager.existsBy(BlockedEmail, { companyId, email })) return;
      await this.notifications.enqueue(manager, {
        companyId,
        type: NotificationType.TICKET_VERIFICATION,
        recipientEmail: email,
        ticketId: null,
      });
    });
  }

  /** Token tek koşullu UPDATE ile tüketilir; yalnızca açık POST ile çağrılır. */
  async createSession(rawToken: string, userAgent?: string) {
    const opened = await this.dataSource.transaction(async (manager) => {
      const token = await this.tokens.consume(
        manager,
        rawToken,
        VerificationPurpose.TICKET_ACCESS,
      );
      if (!token?.ticketId) return null;
      const companyActive = await manager.existsBy(Company, {
        id: token.companyId,
        isActive: true,
      });
      if (!companyActive) return null;
      const ticket = await manager.findOneBy(Ticket, {
        id: token.ticketId,
        companyId: token.companyId,
        requesterEmail: token.email,
        status: Not(TicketStatus.CLOSED),
      });
      if (!ticket) return null;
      const session = await this.sessions.create(manager, {
        type: 'guest',
        companyId: ticket.companyId,
        subjectId: ticket.id,
        version: ticket.accessVersion,
        userAgent,
      });
      return { ticket, session };
    });
    if (!opened) {
      throw new UnauthorizedException('Bağlantı geçersiz veya süresi dolmuş.', {
        errorCode: ErrorCode.VERIFICATION_LINK_INVALID,
      });
    }

    const { ticket, session } = opened;
    const { sid, refreshToken, maxAgeMs } = session;
    const payload: GuestJwtPayload = {
      sub: ticket.id,
      companyId: ticket.companyId,
      type: 'guest',
      ticketId: ticket.id,
      ver: ticket.accessVersion,
      sid,
    };
    return {
      accessToken: await this.jwtService.signAsync(payload),
      refreshToken,
      maxAgeMs,
      ticketId: ticket.id,
    };
  }
}
