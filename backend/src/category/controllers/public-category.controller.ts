import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Public } from '../../security/decorators/auth.decorators.js';
import { CategoryService } from '../services/category.service.js';

/** Ticket açacak kişinin kategori seçebilmesi için kimliksiz liste. */
@Public()
@Controller('public/companies/:companyId/categories')
export class PublicCategoryController {
  constructor(private readonly categories: CategoryService) {}

  @Get()
  findActive(@Param('companyId', ParseUUIDPipe) companyId: string) {
    return this.categories.findActive(companyId);
  }
}
