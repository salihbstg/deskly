import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { DataSource } from 'typeorm';
import { RateLimitService, tooManyRequests } from '../common/rate-limit.js';
import type { AuthContext } from '../security/auth.types.js';
import { Ticket } from './entities/ticket.entity.js';

/** Gönderen ve ticket başına mesaj sınırları (docs/business-rules.md 6.1). */
export const MESSAGE_LIMITS = {
  customer: { minute: 10, hour: 60 },
  guest: { minute: 10, hour: 60 },
  staff: { minute: 20, hour: 200 },
} as const;

/**
 * Mesaj gönderme route'ları içindir. Kimlik ve yetki guard'larından sonra,
 * Multer dosyaları diske yazmadan önce çalışır (guard'lar interceptor'lardan
 * öncedir); reddedilen istek mesaj, ek veya bildirim üretmez.
 */
@Injectable()
export class MessageRateLimitGuard implements CanActivate {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rateLimit: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const { auth, params } = http.getRequest<{
      auth: AuthContext;
      params: { ticketId?: string };
    }>();
    // Büyük harfli UUID aynı ticket'tır; ayrı sayaç açmamalı.
    const ticketId = params.ticketId?.toLowerCase();
    // Geçersiz biçim ParseUUIDPipe'ta reddedilir.
    if (!ticketId || !isUUID(ticketId)) return true;
    const { type, id, companyId } = auth;
    // Requester'ın sahipliği RequesterTicketGuard'da doğrulandı. Personel için
    // olmayan ticket sayaç açmaz; yanıtı (400/404) servis eskisi gibi verir.
    if (
      type === 'staff' &&
      !(await this.dataSource
        .getRepository(Ticket)
        .existsBy({ id: ticketId, companyId }))
    ) {
      return true;
    }

    const key = `message:${companyId}:${ticketId}:${type}:${id}`;
    const { minute, hour } = MESSAGE_LIMITS[type];
    const retryAfter = this.rateLimit.consume([
      { key: `${key}:minute`, limit: minute, windowSeconds: 60 },
      { key: `${key}:hour`, limit: hour, windowSeconds: 60 * 60 },
    ]);
    if (retryAfter) {
      http
        .getResponse<{ setHeader(name: string, value: string): void }>()
        .setHeader('Retry-After', String(retryAfter));
      throw tooManyRequests();
    }
    return true;
  }
}
