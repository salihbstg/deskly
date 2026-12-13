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
import {
  ChangeRoleDto,
  CreateUserDto,
  UpdateUserDto,
} from '../dto/user.dto.js';
import { UserRole } from '../enums/user-role.enum.js';
import { UserService } from '../services/user.service.js';

@Roles(UserRole.FOUNDER)
@Controller('users')
export class UserController {
  constructor(private readonly users: UserService) {}

  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateUserDto) {
    return this.users.create(auth.companyId, auth.id, dto);
  }

  @Get()
  findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: PaginationQueryDto,
  ) {
    return this.users.findAll(auth.companyId, query);
  }

  /** ':id' route'undan önce tanımlanmalı. Founder ticket ataması yapmaz. */
  @Get('assignable')
  @Roles(UserRole.EMPLOYEE)
  findAssignable(
    @CurrentAuth() auth: AuthContext,
    @Query() query: PaginationQueryDto,
  ) {
    return this.users.findAssignable(auth.companyId, query);
  }

  @Get(':id')
  findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.users.findOne(auth.companyId, id);
  }

  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.users.update(auth.companyId, auth.id, id, dto);
  }

  @Patch(':id/role')
  changeRole(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeRoleDto,
  ) {
    return this.users.changeRole(auth.companyId, auth.id, id, dto.role);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.users.deactivate(auth.companyId, auth.id, id);
  }

  @Post(':id/activate')
  @HttpCode(HttpStatus.OK)
  activate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.users.activate(auth.companyId, auth.id, id);
  }
}
