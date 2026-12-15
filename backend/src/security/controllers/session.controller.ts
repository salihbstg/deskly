import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { RateLimit, RateLimitGuard } from '../../common/rate-limit.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import {
  Accounts,
  CurrentAuth,
  Public,
  Requesters,
  Roles,
} from '../decorators/auth.decorators.js';
import { SessionScopeDto } from '../dto/auth.dto.js';
import {
  type SessionOwner,
  SessionService,
} from '../services/session.service.js';
import { cookieName, SessionCookies } from '../session-cookies.js';

/** Cihaz listesi hesaplara özeldir; misafirin hesabı yoktur. */
const accountOnly = (
  auth: SessionOwner & { sessionId?: string; accountId?: string },
): SessionOwner & { sessionId?: string } => {
  if (auth.type === 'guest') throw new ForbiddenException();
  // Hesaptan türeyen token'da cihazlar hesap oturumlarıdır.
  if (auth.type !== 'account' && auth.accountId) {
    const { accountId: id, sessionId } = auth;
    return { type: 'account', id, sessionId };
  }
  return auth;
};

@UseGuards(RateLimitGuard)
@Controller('auth')
export class SessionController {
  constructor(
    private readonly sessions: SessionService,
    private readonly cookies: SessionCookies,
  ) {}

  /** Kimlik refresh çerezidir; access token istenmez. */
  @Public()
  @Post('refresh')
  @RateLimit(300, 15 * 60)
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() { type, ticketId }: SessionScopeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.cookies.assertCsrf(req);
    const name = cookieName(type, ticketId);
    const raw = this.cookies.read(req, name);
    if (!raw) throw new UnauthorizedException('Oturum geçersiz.');
    // Başarısızlıkta çerez silinmez: başka sekmenin yeni çerezini ezebilir.
    const { accessToken, rotated } = await this.sessions.refresh(
      type,
      ticketId,
      raw,
    );
    if (rotated) this.cookies.set(res, name, rotated);
    return { accessToken, tokenType: 'Bearer' };
  }

  /** Süresi dolmuş access token ile de çalışır. */
  @Public()
  @Post('logout')
  @RateLimit(60, 15 * 60)
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Body() { type, ticketId }: SessionScopeDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    this.cookies.assertCsrf(req);
    const name = cookieName(type, ticketId);
    const raw = this.cookies.read(req, name);
    if (raw) await this.sessions.revokeByToken(raw);
    this.cookies.clear(res, name);
  }

  @Get('sessions')
  @Roles(UserRole.FOUNDER, UserRole.EMPLOYEE)
  @Requesters()
  @Accounts()
  list(@CurrentAuth() auth: SessionOwner) {
    return this.sessions.list(accountOnly(auth));
  }

  @Delete('sessions/:id')
  @Roles(UserRole.FOUNDER, UserRole.EMPLOYEE)
  @Requesters()
  @Accounts()
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(
    @CurrentAuth() auth: SessionOwner & { sessionId?: string },
    @Param('id', ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const owner = accountOnly(auth);
    await this.sessions.revoke(owner, id);
    if (id === auth.sessionId) {
      this.cookies.clear(res, cookieName(owner.type));
    }
  }

  /** Bu cihaz dahil hesabın tüm oturumları. */
  @Delete('sessions')
  @Roles(UserRole.FOUNDER, UserRole.EMPLOYEE)
  @Requesters()
  @Accounts()
  @HttpCode(HttpStatus.NO_CONTENT)
  async revokeAll(
    @CurrentAuth() auth: SessionOwner,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const owner = accountOnly(auth);
    await this.sessions.revokeAll(owner);
    // Bağlantıyla açılmış üyelik oturumları da kapanır.
    if (owner !== auth) await this.sessions.revokeAll(auth);
    this.cookies.clear(res, cookieName(owner.type));
  }
}
