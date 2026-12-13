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

/** Bellek içi sabit pencere sayacı; tek uygulama örneği için geçerlidir. */
@Injectable()
export class RateLimitService {
  private readonly windows = new Map<
    string,
    { count: number; resetAt: number }
  >();

  hit(key: string, limit: number, windowSeconds: number): void {
    const now = Date.now();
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
    if (++window.count > limit) {
      throw new HttpException(
        'Çok fazla istek. Lütfen daha sonra tekrar deneyin.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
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
