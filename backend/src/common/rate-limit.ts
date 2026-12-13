import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Module,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

export const tooManyRequests = () =>
  new HttpException(
    'Çok fazla istek. Lütfen daha sonra tekrar deneyin.',
    HttpStatus.TOO_MANY_REQUESTS,
  );

export interface Limit {
  key: string;
  limit: number;
  windowSeconds: number;
}

/** Bellek içi sabit pencere sayacı; tek uygulama örneği için geçerlidir. */
@Injectable()
export class RateLimitService {
  private readonly windows = new Map<
    string,
    { count: number; resetAt: number }
  >();

  hit(key: string, limit: number, windowSeconds: number): void {
    if (++this.window(key, windowSeconds, Date.now()).count > limit) {
      throw tooManyRequests();
    }
  }

  /**
   * Tüm pencerelerde yer varsa hepsini artırıp 0 döner. Yoksa hiçbirini
   * artırmaz; dolu pencerelerin tamamının açılacağı ana kalan saniyeyi döner.
   */
  consume(limits: Limit[]): number {
    const now = Date.now();
    const windows = limits.map(({ key, limit, windowSeconds }) => ({
      limit,
      window: this.window(key, windowSeconds, now),
    }));
    const waits = windows
      .filter(({ limit, window }) => window.count >= limit)
      .map(({ window }) => window.resetAt - now);
    if (waits.length) return Math.ceil(Math.max(...waits) / 1000);
    for (const { window } of windows) window.count++;
    return 0;
  }

  /** Geçerli pencere; yoksa veya süresi dolduysa sıfırdan açılır. */
  private window(key: string, windowSeconds: number, now: number) {
    if (this.windows.size > 10_000) {
      for (const [k, w] of this.windows) {
        if (w.resetAt <= now) this.windows.delete(k);
      }
    }
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      window = { count: 0, resetAt: now + windowSeconds * 1000 };
      this.windows.set(key, window);
    }
    return window;
  }
}

const RATE_LIMIT = 'rateLimit';
export const RateLimit = (limit: number, windowSeconds: number) =>
  SetMetadata(RATE_LIMIT, { limit, windowSeconds });

/** İstemci IP'si ve route başına sınır uygular. */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rateLimit: RateLimitService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const options = this.reflector.get<{
      limit: number;
      windowSeconds: number;
    }>(RATE_LIMIT, context.getHandler());
    if (options) {
      const { ip } = context.switchToHttp().getRequest<{ ip: string }>();
      const route = `${context.getClass().name}.${context.getHandler().name}`;
      this.rateLimit.hit(
        `ip:${route}:${ip}`,
        options.limit,
        options.windowSeconds,
      );
    }
    return true;
  }
}

@Module({
  providers: [RateLimitService, RateLimitGuard],
  exports: [RateLimitService, RateLimitGuard],
})
export class RateLimitModule {}
