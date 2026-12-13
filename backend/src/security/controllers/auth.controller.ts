import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RateLimit, RateLimitGuard } from '../../common/rate-limit.js';
import { Public } from '../decorators/auth.decorators.js';
import { CreateSessionDto, LoginRequestDto } from '../dto/auth.dto.js';
import { AccountType, AuthService } from '../services/auth.service.js';

const ACCEPTED = {
  message: 'Hesap mevcutsa giriş bağlantısı e-posta ile gönderilecek.',
};

@Public()
@UseGuards(RateLimitGuard)
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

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
  createStaffSession(@Body() dto: CreateSessionDto) {
    return this.authService.createSession('staff', dto.token);
  }

  @Post('customer/sessions')
  @RateLimit(10, 15 * 60)
  createCustomerSession(@Body() dto: CreateSessionDto) {
    return this.authService.createSession('customer', dto.token);
  }

  private request(type: AccountType, dto: LoginRequestDto) {
    this.authService.requestLogin(type, dto.companyId, dto.email);
    return ACCEPTED;
  }
}
