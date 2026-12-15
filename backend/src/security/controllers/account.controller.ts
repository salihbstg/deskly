import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { RateLimit, RateLimitGuard } from '../../common/rate-limit.js';
import type { AccountContext } from '../auth.types.js';
import {
  Accounts,
  CurrentAuth,
  Public,
} from '../decorators/auth.decorators.js';
import {
  AccountEmailDto,
  AccountLoginDto,
  SetPasswordDto,
  TokenDto,
} from '../dto/account.dto.js';
import { AccountEmailService } from '../services/account-email.service.js';
import { AccountService } from '../services/account.service.js';
import { cookieName, SessionCookies } from '../session-cookies.js';

@UseGuards(RateLimitGuard)
@Controller('auth/account')
export class AccountController {
  constructor(
    private readonly accounts: AccountService,
    private readonly cookies: SessionCookies,
    private readonly emailChanges: AccountEmailService,
  ) {}

  /** `email` yeni adres, `password` mevcut paroladır. */
  @Post('email-change-requests')
  @Accounts()
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.ACCEPTED)
  async requestEmailChange(
    @CurrentAuth() auth: AccountContext,
    @Body() { email, password }: AccountLoginDto,
  ) {
    await this.emailChanges.request(auth.id, password, email);
    return { message: 'Yeni adresinize doğrulama bağlantısı gönderilecek.' };
  }

  @Public()
  @Post('email-changes')
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.OK)
  confirmEmailChange(@Body() { token }: TokenDto) {
    return this.emailChanges.confirm(token);
  }

  @Public()
  @Post('setup-requests')
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.ACCEPTED)
  requestSetup(@Body() { email }: AccountEmailDto) {
    this.accounts.requestSetup(email);
    return {
      message: 'Adresinize devam etmeniz için bir bağlantı gönderilecek.',
    };
  }

  @Public()
  @Post('setup')
  @RateLimit(10, 15 * 60)
  async setup(
    @Body() { token, password }: SetPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const issued = await this.accounts.setup(
      token,
      password,
      req.headers['user-agent'],
    );
    return this.cookies.open(req, res, cookieName('account'), issued);
  }

  @Public()
  @Post('sessions')
  @RateLimit(20, 15 * 60)
  async login(
    @Body() { email, password }: AccountLoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const issued = await this.accounts.login(
      email,
      password,
      req.headers['user-agent'],
    );
    return this.cookies.open(req, res, cookieName('account'), issued);
  }

  @Public()
  @Post('password-reset-requests')
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.ACCEPTED)
  requestPasswordReset(@Body() { email }: AccountEmailDto) {
    this.accounts.requestPasswordReset(email);
    return {
      message: 'Hesap mevcutsa sıfırlama bağlantısı e-posta ile gönderilecek.',
    };
  }

  @Public()
  @Post('password-resets')
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.NO_CONTENT)
  resetPassword(@Body() { token, password }: SetPasswordDto): Promise<void> {
    return this.accounts.resetPassword(token, password);
  }

  @Get('me')
  @Accounts()
  me(@CurrentAuth() auth: AccountContext) {
    return this.accounts.profile(auth.id);
  }
}
