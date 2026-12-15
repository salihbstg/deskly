import { ForbiddenException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { parseCorsOrigins } from '../common/http-setup.js';
import {
  IssuedRefreshToken,
  SessionService,
} from './services/session.service.js';
import { SessionType } from './session-scope.js';

/** Tarayıcılar başka origin'den bu başlığı ancak CORS izniyle gönderebilir. */
export const CSRF_HEADER = 'x-deskly-csrf';

/** Nginx ve Vite proxy'si /api önekini sildiği için tarayıcının gördüğü yol. */
const DEFAULT_PATH = '/api/auth';

/** Misafir erişimi ticket başınadır; her ticket'ın çerezi ayrıdır. */
export const cookieName = (type: SessionType, ticketId?: string) =>
  type === 'guest' ? `deskly_rt_guest_${ticketId}` : `deskly_rt_${type}`;

/** Refresh çerezinin okunması, yazılması ve CSRF denetimi. */
@Injectable()
export class SessionCookies {
  constructor(
    private readonly config: ConfigService,
    private readonly sessions: SessionService,
  ) {}

  read(req: Request, name: string): string | undefined {
    for (const part of req.headers.cookie?.split(';') ?? []) {
      const [key, ...value] = part.split('=');
      if (key.trim() === name) return value.join('=').trim() || undefined;
    }
    return undefined;
  }

  set(
    res: Response,
    name: string,
    { refreshToken, maxAgeMs }: IssuedRefreshToken,
  ): void {
    res.cookie(name, refreshToken, { ...this.options(), maxAge: maxAgeMs });
  }

  clear(res: Response, name: string): void {
    res.clearCookie(name, this.options());
  }

  /** Özel başlık zorunlu; Origin varsa uygulamanın kendisine ait olmalı. */
  passesCsrf(req: Request): boolean {
    if (req.headers[CSRF_HEADER] !== '1') return false;
    const { origin } = req.headers;
    if (!origin) return true;
    if (req.headers['sec-fetch-site'] === 'same-origin') return true;
    const appUrl = this.config.get<string>('APP_URL');
    return [
      ...(appUrl && URL.canParse(appUrl) ? [new URL(appUrl).origin] : []),
      ...parseCorsOrigins(this.config.get('CORS_ORIGINS')),
    ].includes(origin);
  }

  assertCsrf(req: Request): void {
    if (!this.passesCsrf(req)) {
      throw new ForbiddenException('İstek doğrulanamadı.');
    }
  }

  /**
   * Yeni oturumun yanıtı. Çerez yalnızca CSRF denetimini geçen isteğe yazılır:
   * başka bir siteden gönderilen form tarayıcıya oturum yerleştiremez. Aynı
   * çerezdeki önceki oturum kapatılır.
   */
  async open(
    req: Request,
    res: Response,
    name: string,
    issued: IssuedRefreshToken & { accessToken: string },
  ) {
    if (this.passesCsrf(req)) {
      const previous = this.read(req, name);
      if (previous) await this.sessions.revokeByToken(previous, 'REPLACED');
      this.set(res, name, issued);
    }
    return { accessToken: issued.accessToken, tokenType: 'Bearer' };
  }

  private options() {
    return {
      httpOnly: true,
      // http://localhost tarayıcılarca güvenli bağlam sayılır.
      secure: true,
      sameSite: 'strict' as const,
      path: this.config.get<string>('AUTH_COOKIE_PATH') || DEFAULT_PATH,
    };
  }
}
