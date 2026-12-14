import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Company } from './entities/company.entity.js';
import { CompanyService } from './services/company.service.js';
import { CompanyController } from './controller/company.controller.js';
import { PublicCompanyController } from './controller/public-company.controller.js';

import { RateLimitModule } from '../common/rate-limit.js';

@Module({
  imports: [TypeOrmModule.forFeature([Company]), RateLimitModule],
  controllers: [CompanyController, PublicCompanyController],
  providers: [CompanyService],
  exports: [CompanyService],
})
export class CompanyModule {}
