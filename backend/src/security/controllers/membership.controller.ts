import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { RateLimit, RateLimitGuard } from '../../common/rate-limit.js';
import type { AccountContext } from '../auth.types.js';
import { Accounts, CurrentAuth } from '../decorators/auth.decorators.js';
import { MembershipDto } from '../dto/account.dto.js';
import { MembershipService } from '../services/membership.service.js';

@Accounts()
@UseGuards(RateLimitGuard)
@Controller('auth')
export class MembershipController {
  constructor(private readonly memberships: MembershipService) {}

  @Get('memberships')
  list(@CurrentAuth() auth: AccountContext) {
    return this.memberships.list(auth.id);
  }

  @Post('memberships/claims')
  @RateLimit(60, 15 * 60)
  @HttpCode(HttpStatus.NO_CONTENT)
  claim(@CurrentAuth() auth: AccountContext, @Body() dto: MembershipDto) {
    return this.memberships.claim(auth.id, dto);
  }

  @Post('memberships/declines')
  @RateLimit(60, 15 * 60)
  @HttpCode(HttpStatus.NO_CONTENT)
  decline(@CurrentAuth() auth: AccountContext, @Body() dto: MembershipDto) {
    return this.memberships.decline(auth.id, dto);
  }

  @Post('context')
  @RateLimit(300, 15 * 60)
  @HttpCode(HttpStatus.OK)
  context(@CurrentAuth() auth: AccountContext, @Body() dto: MembershipDto) {
    return this.memberships.context(auth, dto);
  }
}
