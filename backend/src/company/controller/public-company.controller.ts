import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { Public } from '../../security/decorators/auth.decorators.js';
import { CompanyService } from '../services/company.service.js';

/** Portalın kimliksiz ihtiyaç duyduğu şirket adı ve erişim modu. */
@Public()
@Controller('public/companies/:companyId')
export class PublicCompanyController {
  constructor(private readonly companies: CompanyService) {}

  @Get()
  findActive(@Param('companyId', ParseUUIDPipe) companyId: string) {
    return this.companies.findPublic(companyId);
  }
}
