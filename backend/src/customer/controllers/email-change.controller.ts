import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RateLimit, RateLimitGuard } from '../../common/rate-limit.js';
import { CreateSessionDto } from '../../security/dto/auth.dto.js';
import { Public } from '../../security/decorators/auth.decorators.js';
import { EmailChangeService } from '../services/email-change.service.js';

/** Yeni adrese gönderilen token'ı tüketir; yalnızca açık POST ile. */
@Public()
@UseGuards(RateLimitGuard)
@Controller('auth')
export class EmailChangeController {
  constructor(private readonly emailChanges: EmailChangeService) {}

  @Post('email-change-confirmations')
  @RateLimit(10, 15 * 60)
  @HttpCode(HttpStatus.NO_CONTENT)
  confirm(@Body() dto: CreateSessionDto): Promise<void> {
    return this.emailChanges.confirm(dto.token);
  }
}
