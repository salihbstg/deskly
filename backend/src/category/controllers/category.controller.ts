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
import { CreateCategoryDto, UpdateCategoryDto } from '../dto/category.dto.js';
import { CategoryService } from '../services/category.service.js';

@Roles(UserRole.FOUNDER)
@Controller('categories')
export class CategoryController {
  constructor(private readonly categories: CategoryService) {}

  @Post()
  create(@CurrentAuth() auth: AuthContext, @Body() dto: CreateCategoryDto) {
    return this.categories.create(auth.companyId, auth.id, dto);
  }

  @Get()
  @Roles(UserRole.FOUNDER, UserRole.EMPLOYEE)
  findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: PaginationQueryDto,
  ) {
    return this.categories.findAll(auth.companyId, query);
  }

  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categories.update(auth.companyId, auth.id, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.categories.deactivate(auth.companyId, auth.id, id);
  }
}
