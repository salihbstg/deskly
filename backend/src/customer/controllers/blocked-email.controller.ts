import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { PaginationQueryDto } from '../../common/pagination.js';
import type { AuthContext } from '../../security/auth.types.js';
import {
  CurrentAuth,
  Roles,
} from '../../security/decorators/auth.decorators.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { BlockEmailDto } from '../dto/customer.dto.js';
import { BlockedEmailService } from '../services/blocked-email.service.js';

@Roles(UserRole.FOUNDER, UserRole.EMPLOYEE)
@Controller('blocked-emails')
export class BlockedEmailController {
  constructor(private readonly blockedEmails: BlockedEmailService) {}

  @Post()
  block(@CurrentAuth() auth: AuthContext, @Body() dto: BlockEmailDto) {
    return this.blockedEmails.block(auth.companyId, dto.email, auth.id);
  }

  @Get()
  findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: PaginationQueryDto,
  ) {
    return this.blockedEmails.findAll(auth.companyId, query);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.blockedEmails.remove(auth.companyId, id, auth.id);
  }
}
