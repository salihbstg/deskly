import { isIP } from 'node:net';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { validationException } from './errors/validation.js';
import { REQUEST_ID_HEADER, requestContext } from './request-context.js';

const NAMED_RANGES = ['loopback', 'linklocal', 'uniquelocal'];
const MAX_HOPS = 10;

const isAddressOrRange = (entry: string) => {
  if (NAMED_RANGES.includes(entry)) return true;
  const [address, prefix, ...rest] = entry.split('/');
  const version = isIP(address);
  if (!version || rest.length) return false;
  if (prefix === undefined) return true;
  // /0 herkese güvenmek demektir.
  return (
    /^\d+$/.test(prefix) &&
    Number(prefix) > 0 &&
    Number(prefix) <= (version === 4 ? 32 : 128)
  );
};

/**
 * TRUST_PROXY: boş (hiçbir proxy'ye güvenme), proxy hop sayısı veya virgülle
 * ayrılmış adres/CIDR listesi. "true" bilinçli olarak desteklenmez.
 */
export function parseTrustProxy(value?: string): number | string[] | false {
  const text = value?.trim() ?? '';
  if (!text || text === '0' || text === 'false') return false;
  if (/^\d+$/.test(text) && Number(text) <= MAX_HOPS) return Number(text);
  const entries = text.split(',').map((e) => e.trim());
  if (!entries.every(isAddressOrRange)) {
    throw new Error(
      'TRUST_PROXY hop sayısı veya IP/CIDR listesi olmalıdır ("true" kabul edilmez).',
    );
  }
  return entries;
}

/** CORS_ORIGINS: virgülle ayrılmış tam origin listesi; boşsa CORS kapalıdır. */
export function parseCorsOrigins(value?: string): string[] {
  const origins = (value ?? '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  for (const origin of origins) {
    if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
      throw new Error(
        `CORS_ORIGINS geçersiz origin içeriyor: ${origin} ("*" kabul edilmez).`,
      );
    }
  }
  return origins;
}

/** main.ts ve E2E testlerinin ortak HTTP ayarları. */
export function configureApp(app: NestExpressApplication): void {
  const config = app.get(ConfigService);
  // Kullanılan yazılımı yanıtlarda bildirme.
  app.disable('x-powered-by');
  // Diğer her şeyden önce: hatalar ve loglar istek kimliğini taşır.
  app.use(requestContext);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      exceptionFactory: validationException,
    }),
  );

  const proxy = parseTrustProxy(config.get('TRUST_PROXY'));
  if (proxy !== false) app.set('trust proxy', proxy);

  const origin = parseCorsOrigins(config.get('CORS_ORIGINS'));
  if (origin.length) {
    app.enableCors({
      origin,
      // Ayrı origin'deki arayüz refresh çerezini gönderebilsin.
      credentials: true,
      exposedHeaders: ['Content-Disposition', 'Retry-After', REQUEST_ID_HEADER],
    });
  }
}
