import { randomBytes } from 'node:crypto';
import {
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Interval } from '@nestjs/schedule';
import { DataSource, EntityManager, FindOptionsWhere, IsNull } from 'typeorm';
import { ErrorCode } from '../../common/errors/error-code.js';
import { Company } from '../../company/entities/company.entity.js';
import { hashToken } from '../../email/services/token.service.js';
import { Ticket } from '../../ticket/entities/ticket.entity.js';
import { TicketStatus } from '../../ticket/enums/ticket-status.enum.js';
import {
  AccountContext,
  AccountJwtPayload,
  GuestJwtPayload,
} from '../auth.types.js';
import { Account } from '../entities/account.entity.js';
import { AuthSession } from '../entities/auth-session.entity.js';
import { RefreshToken } from '../entities/refresh-token.entity.js';
import { SessionSubject } from '../enums/session-subject.enum.js';
import {
  liveSession,
  SESSION_SUBJECTS,
  SessionType,
} from '../session-scope.js';

const DAY = 24 * 60 * 60_000;

/** Kullanılmadan (idle) ve her durumda (absolute) biteceği süreler. */
export const SESSION_LIFETIMES: Record<
  SessionSubject,
  { idle: number; absolute: number }
> = {
  STAFF: { idle: 7 * DAY, absolute: 30 * DAY },
  CUSTOMER: { idle: 30 * DAY, absolute: 90 * DAY },
  GUEST: { idle: 7 * DAY, absolute: 30 * DAY },
  ACCOUNT: { idle: 30 * DAY, absolute: 90 * DAY },
};

/**
 * Az önce kullanılmış bir refresh token'ın çalıntı sayılmadığı süre: aynı
 * çerezle eşzamanlı yenileyen sekmeler oturumdan atılmaz.
 */
export const REFRESH_GRACE_MS = 10_000;

/** Biten oturumlar bu süre sonunda silinir. */
const RETENTION = '7 days';

export interface NewSession {
  type: SessionType;
  companyId: string | null;
  subjectId: string;
  /** Ticket erişim sürümü. */
  version?: number;
  userAgent?: string;
}

export interface IssuedRefreshToken {
  refreshToken: string;
  maxAgeMs: number;
}

/** Sunucu taraflı oturumlar. Refresh token'ların yalnızca özeti saklanır. */
@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
  ) {}

  /** Giriş token'ını tüketen transaction içinde çağrılır. */
  async create(manager: EntityManager, input: NewSession) {
    const subjectType = SESSION_SUBJECTS[input.type];
    const { idle, absolute } = SESSION_LIFETIMES[subjectType];
    const now = Date.now();
    const session = await manager.save(AuthSession, {
      companyId: input.companyId,
      subjectType,
      ticketId: input.type === 'guest' ? input.subjectId : null,
      accountId: input.type === 'account' ? input.subjectId : null,
      subjectVersion: input.version ?? 0,
      userAgent: input.userAgent?.slice(0, 255) ?? null,
      lastUsedAt: new Date(now),
      idleExpiresAt: new Date(now + idle),
      absoluteExpiresAt: new Date(now + absolute),
    });
    return {
      sid: session.id,
      refreshToken: await this.addToken(manager, session.id),
      maxAgeMs: idle,
    };
  }

  /**
   * Token'ı döndürür: eskisi kullanılmış sayılır, yenisi verilir. Tolerans
   * süresi içinde ikinci kez gelen token yalnızca access token alır; sonrasında
   * gelirse oturum iptal edilir.
   */
  async refresh(
    type: SessionType,
    ticketId: string | undefined,
    raw: string,
  ): Promise<{ accessToken: string; rotated?: IssuedRefreshToken }> {
    // Hata transaction dışında atılır: yeniden kullanım iptali kalıcı olmalı.
    const outcome = await this.dataSource.transaction(async (manager) => {
      const found = await manager.findOneBy(RefreshToken, {
        tokenHash: hashToken(raw),
      });
      if (!found) return null;
      // Aynı oturumu yenileyen istekler sıraya girer; token kilit altında
      // yeniden okunur.
      const session = await manager.findOne(AuthSession, {
        where: { id: found.sessionId },
        lock: { mode: 'pessimistic_write' },
      });
      const token = await manager.findOneBy(RefreshToken, { id: found.id });
      const now = Date.now();
      if (
        !session ||
        !token ||
        session.revokedAt ||
        session.idleExpiresAt.getTime() <= now ||
        session.absoluteExpiresAt.getTime() <= now ||
        session.subjectType !== SESSION_SUBJECTS[type] ||
        (type === 'guest' && session.ticketId !== ticketId)
      ) {
        return null;
      }
      if (token.usedAt && now - token.usedAt.getTime() > REFRESH_GRACE_MS) {
        await this.revokeWhere(manager, { id: session.id }, 'REUSE');
        this.logger.warn(
          `Kullanılmış refresh token yeniden geldi; oturum ${session.id} iptal edildi.`,
        );
        return null;
      }

      const payload = await this.payloadFor(manager, session);
      if (!payload || payload === ErrorCode.TICKET_CLOSED) return payload;
      if (token.usedAt) return { payload };

      await manager.update(
        RefreshToken,
        { id: token.id },
        { usedAt: new Date(now) },
      );
      const idleExpiresAt = Math.min(
        now + SESSION_LIFETIMES[session.subjectType].idle,
        session.absoluteExpiresAt.getTime(),
      );
      await manager.update(
        AuthSession,
        { id: session.id },
        { lastUsedAt: new Date(now), idleExpiresAt: new Date(idleExpiresAt) },
      );
      return {
        payload,
        rotated: {
          refreshToken: await this.addToken(manager, session.id),
          maxAgeMs: idleExpiresAt - now,
        },
      };
    });

    if (outcome === ErrorCode.TICKET_CLOSED) {
      throw new UnauthorizedException(
        'Bu destek talebi kapatıldığı için artık erişilemiyor.',
        { errorCode: ErrorCode.TICKET_CLOSED },
      );
    }
    if (!outcome) throw new UnauthorizedException('Oturum geçersiz.');
    return {
      accessToken: await this.jwtService.signAsync(outcome.payload),
      rotated: outcome.rotated,
    };
  }

  /** Kullanılmış olsa da zincirdeki herhangi bir token oturumu kapatır. */
  async revokeByToken(raw: string, reason = 'LOGOUT'): Promise<void> {
    const { manager } = this.dataSource;
    const token = await manager.findOneBy(RefreshToken, {
      tokenHash: hashToken(raw),
    });
    if (token) {
      await this.revokeWhere(manager, { id: token.sessionId }, reason);
    }
  }

  /** Hesabın açık oturumları; misafirin hesabı olmadığından listesi yoktur. */
  async list({ id, sessionId }: AccountContext & { sessionId?: string }) {
    const sessions = await this.dataSource.manager.find(AuthSession, {
      where: liveSession({ type: 'account', companyId: null, sub: id }),
      order: { lastUsedAt: 'DESC', id: 'ASC' },
      take: 100,
    });
    return sessions.map((s) => ({
      id: s.id,
      userAgent: s.userAgent,
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt,
      current: s.id === sessionId,
    }));
  }

  async revoke({ id: sub }: AccountContext, id: string): Promise<void> {
    const { manager } = this.dataSource;
    const where = {
      ...liveSession({ type: 'account', companyId: null, sub }),
      id,
    };
    if (!(await manager.existsBy(AuthSession, where))) {
      throw new NotFoundException('Oturum bulunamadı.');
    }
    await this.revokeWhere(manager, { id }, 'DEVICE');
  }

  async revokeAll({ id }: AccountContext): Promise<void> {
    await this.revokeAccount(this.dataSource.manager, id, 'ALL');
  }

  async revokeAccount(
    manager: EntityManager,
    accountId: string,
    reason: string,
  ): Promise<void> {
    await this.revokeWhere(manager, { accountId }, reason);
  }

  @Interval(60 * 60_000)
  async cleanup(): Promise<void> {
    try {
      await this.dataSource.query(
        `DELETE FROM auth_sessions
         WHERE least(idle_expires_at, absolute_expires_at, revoked_at)
               < now() - $1::interval`,
        [RETENTION],
      );
    } catch (error) {
      this.logger.error(`Oturum temizliği başarısız: ${(error as Error).name}`);
    }
  }

  private async addToken(manager: EntityManager, sessionId: string) {
    const raw = randomBytes(32).toString('base64url');
    await manager.insert(RefreshToken, {
      sessionId,
      tokenHash: hashToken(raw),
    });
    return raw;
  }

  private async revokeWhere(
    manager: EntityManager,
    where: FindOptionsWhere<AuthSession>,
    reason: string,
  ) {
    await manager.update(
      AuthSession,
      { ...where, revokedAt: IsNull() },
      { revokedAt: new Date(), revokeReason: reason },
    );
  }

  /** Özne hâlâ erişebiliyorsa yeni access token'ın içeriği. */
  private async payloadFor(
    manager: EntityManager,
    session: AuthSession,
  ): Promise<
    GuestJwtPayload | AccountJwtPayload | typeof ErrorCode.TICKET_CLOSED | null
  > {
    const { id: sid, subjectVersion: ver } = session;
    if (session.subjectType === SessionSubject.ACCOUNT) {
      const sub = session.accountId!;
      const active = await manager.existsBy(Account, {
        id: sub,
        isActive: true,
      });
      return active ? { sub, type: 'account', sid } : null;
    }
    // Eski personel ve müşteri oturumları yenilenemez.
    if (session.subjectType !== SessionSubject.GUEST) return null;
    const companyId = session.companyId!;
    if (!(await manager.existsBy(Company, { id: companyId, isActive: true }))) {
      return null;
    }
    const ticketId = session.ticketId!;
    const ticket = await manager.findOneBy(Ticket, {
      id: ticketId,
      companyId,
      accessVersion: ver,
    });
    if (!ticket) return null;
    if (ticket.status === TicketStatus.CLOSED) return ErrorCode.TICKET_CLOSED;
    return { sub: ticketId, companyId, type: 'guest', ticketId, ver, sid };
  }
}
