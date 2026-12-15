import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RateLimitModule } from '../common/rate-limit.js';
import { EmailModule } from '../email/email.module.js';
import { BlockedEmailController } from './controllers/blocked-email.controller.js';
import { CustomerController } from './controllers/customer.controller.js';
import { EmailChangeController } from './controllers/email-change.controller.js';
import { BlockedEmail } from './entities/blocked-email.entity.js';
import { Customer } from './entities/customer.entity.js';
import { BlockedEmailService } from './services/blocked-email.service.js';
import { CustomerService } from './services/customer.service.js';
import { EmailChangeService } from './services/email-change.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Customer, BlockedEmail]),
    EmailModule,
    RateLimitModule,
  ],
  controllers: [
    CustomerController,
    BlockedEmailController,
    EmailChangeController,
  ],
  providers: [CustomerService, BlockedEmailService, EmailChangeService],
  exports: [BlockedEmailService, EmailChangeService],
})
export class CustomerModule {}
