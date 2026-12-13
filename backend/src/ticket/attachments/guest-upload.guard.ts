import {
  BadRequestException,
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { DataSource } from 'typeorm';
import { VerificationPurpose } from '../../email/enums/verification-purpose.enum.js';
import { TokenService } from '../../email/services/token.service.js';
import type { AuthContext } from '../../security/auth.types.js';
import { ErrorCode } from '../../common/errors/error-code.js';

export const VERIFICATION_HEADER = 'x-verification-token';

type UploadRequest = Request & {
  auth?: AuthContext;
  guestUploadToken?: string;
};

/**
 * Multipart ticket açan misafirin token'ı, Multer diske yazmadan önce burada
 * doğrulanır (guard'lar interceptor'lardan önce çalışır). Token tüketilmez.
 * JSON istekleri aynen geçer.
 */
@Injectable()
export class GuestUploadGuard implements CanActivate {
  constructor(
    private readonly dataSource: DataSource,
    private readonly tokens: TokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<UploadRequest>();
    // Multer ile aynı içerik türü denetimi.
    if (!request.is('multipart')) return true;

    const token = request.headers[VERIFICATION_HEADER];
    if (request.auth) {
      if (token !== undefined) {
        throw new BadRequestException('Oturumla birlikte token gönderilmez.');
      }
      return true;
    }
    const valid =
      typeof token === 'string' &&
      token.length >= 20 &&
      token.length <= 200 &&
      (await this.tokens.peek(
        this.dataSource.manager,
        token,
        VerificationPurpose.TICKET_CREATION,
      ));
    if (!valid) {
      throw new UnauthorizedException('Bağlantı geçersiz veya süresi dolmuş.', {
        errorCode: ErrorCode.VERIFICATION_LINK_INVALID,
      });
    }
    request.guestUploadToken = token;
    return true;
  }
}

/** Guard'ın multipart istekte doğruladığı misafir token'ı. */
export const GuestUploadToken = createParamDecorator(
  (_: unknown, context: ExecutionContext) =>
    context.switchToHttp().getRequest<UploadRequest>().guestUploadToken,
);
