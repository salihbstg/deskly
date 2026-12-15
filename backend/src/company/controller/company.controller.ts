import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { RateLimit, RateLimitGuard } from '../../common/rate-limit.js';
import type { AccountContext, AuthContext } from '../../security/auth.types.js';
import {
  Accounts,
  CurrentAuth,
  Roles,
} from '../../security/decorators/auth.decorators.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { CompanyService } from '../services/company.service.js';
import { CreateCompanyDto } from '../dto/create.company.dto.js';
import { UpdateCompanyDto } from '../dto/update.company.dto.js';
import { ListCompaniesQueryDto } from '../dto/list.companies.query.dto.js';

@Controller('companies')
export class CompanyController {
  constructor(private readonly companyService: CompanyService) {}

  /** Doğrulanmış hesap ister; hesap oturumu yine şirket verisi okuyamaz. */
  @Post()
  @Accounts()
  @UseGuards(RateLimitGuard)
  @RateLimit(5, 60 * 60)
  createCompany(
    @CurrentAuth() auth: AccountContext,
    @Body() createCompanyDto: CreateCompanyDto,
  ) {
    return this.companyService.create(auth.id, createCompanyDto);
  }

  @Get()
  @Roles(UserRole.FOUNDER)
  findAll(
    @CurrentAuth() auth: AuthContext,
    @Query() query: ListCompaniesQueryDto,
  ) {
    return this.companyService.findAll(auth.companyId, query);
  }

  @Get(':id')
  @Roles(UserRole.FOUNDER)
  findOne(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.companyService.findOne(this.own(auth, id));
  }

  @Patch(':id')
  @Roles(UserRole.FOUNDER)
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateCompanyDto: UpdateCompanyDto,
  ) {
    return this.companyService.update(
      this.own(auth, id),
      auth.id,
      updateCompanyDto,
    );
  }

  @Delete(':id')
  @Roles(UserRole.FOUNDER)
  @HttpCode(HttpStatus.NO_CONTENT)
  deactivate(
    @CurrentAuth() auth: AuthContext,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.companyService.deactivate(this.own(auth, id), auth.id);
  }

  /** Başka şirketin varlığı sızdırılmaz: 404. */
  private own(auth: AuthContext, id: string): string {
    if (auth.companyId !== id.toLowerCase()) {
      throw new NotFoundException('Şirket bulunamadı.');
    }
    return auth.companyId;
  }
}
