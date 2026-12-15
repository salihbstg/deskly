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
import { AccountType, AuthService } from '../services/auth.service.js';
import { cookieName, SessionCookies } from '../session-cookies.js';

const ACCEPTED = {
  message: 'Hesap mevcutsa giriş bağlantısı e-posta ile gönderilecek.',
};

@Public()
@UseGuards(RateLimitGuard)
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly cookies: SessionCookies,
  ) {}

  @Post('staff/login-requests')
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.ACCEPTED)
  requestStaffLogin(@Body() dto: LoginRequestDto) {
    return this.request('staff', dto);
  }

  @Post('customer/login-requests')
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.ACCEPTED)
  requestCustomerLogin(@Body() dto: LoginRequestDto) {
    return this.request('customer', dto);
  }

  @Post('staff/sessions')
  @RateLimit(10, 15 * 60)
  createStaffSession(
    @Body() dto: CreateSessionDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.open('staff', dto, req, res);
  }

  @Post('customer/sessions')
  @RateLimit(10, 15 * 60)
  createCustomerSession(
    @Body() dto: CreateSessionDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.open('customer', dto, req, res);
  }

  private async open(
    type: AccountType,
    { token }: CreateSessionDto,
    req: Request,
    res: Response,
  ) {
    const issued = await this.authService.createSession(
      type,
      token,
      req.headers['user-agent'],
    );
    return this.cookies.open(req, res, cookieName(type), issued);
  }

  private request(type: AccountType, dto: LoginRequestDto) {
    this.authService.requestLogin(type, dto.companyId, dto.email);
    return ACCEPTED;
  }
}
