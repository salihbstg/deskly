import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { CreateCustomerDto, UpdateCustomerDto } from '../dto/customer.dto.js';
import { CustomerService } from '../services/customer.service.js';

@Roles(UserRole.FOUNDER, UserRole.EMPLOYEE)
@Controller('customers')
export class CustomerController {
  constructor(private readonly customers: CustomerService) {}

  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateCustomerDto) {
    return this.customers.create(auth.companyId, auth.id, dto);
  }

  @Get()
  findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: PaginationQueryDto,
  ) {
    return this.customers.findAll(auth.companyId, query);
  }

  @Get(':id')
  findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customers.findOne(auth.companyId, id);
  }

  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customers.update(auth.companyId, id, auth.id, dto);
  }

  @Post(':id/approval')
  @HttpCode(HttpStatus.OK)
  approve(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customers.approve(auth.companyId, id, auth.id);
  }

  @Delete(':id/approval')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeApproval(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customers.revokeApproval(auth.companyId, id, auth.id);
  }

  /** Kayıt silinmez; yalnızca bu şirketteki üyelik kapanır. */
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customers.deactivate(auth.companyId, id, auth.id);
  }

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  activate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customers.activate(auth.companyId, id, auth.id);
  }

  @Post(':id/block')
  @HttpCode(HttpStatus.OK)
  block(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customers.block(auth.companyId, id, auth.id);
  }

  @Delete(':id/block')
  @HttpCode(HttpStatus.NO_CONTENT)
  unblock(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customers.unblock(auth.companyId, id, auth.id);
  }
}
