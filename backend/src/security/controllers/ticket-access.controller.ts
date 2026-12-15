import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { RateLimit, RateLimitGuard } from '../../common/rate-limit.js';
import { Public } from '../decorators/auth.decorators.js';
import { CreateSessionDto, LoginRequestDto } from '../dto/auth.dto.js';
import { TicketAccessService } from '../services/ticket-access.service.js';
import { cookieName, SessionCookies } from '../session-cookies.js';

const ACCEPTED = {
  message: 'Açık bir ticket varsa erişim bağlantısı e-posta ile gönderilecek.',
};

@Public()
@UseGuards(RateLimitGuard)
@Controller('auth')
export class TicketAccessController {
  constructor(
    private readonly access: TicketAccessService,
    private readonly cookies: SessionCookies,
  ) {}

  @Post('ticket-verification-requests')
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.ACCEPTED)
  requestVerification(@Body() dto: LoginRequestDto) {
    this.access.requestVerification(dto.companyId, dto.email);
    return {
      message:
        'Bu adresle talep açılabiliyorsa doğrulama bağlantısı gönderilecek.',
    };
  }

  @Post('ticket-access-requests')
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.ACCEPTED)
  request(@Body() dto: LoginRequestDto) {
    this.access.requestLink(dto.companyId, dto.email);
    return ACCEPTED;
  }

  @Post('ticket-access-sessions')
  @RateLimit(10, 15 * 60)
  async createSession(
    @Body() dto: CreateSessionDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const issued = await this.access.createSession(
      dto.token,
      req.headers['user-agent'],
    );
    const name = cookieName('guest', issued.ticketId);
    return this.cookies.open(req, res, name, issued);
  }
}
