import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BlockedEmailController } from './controllers/blocked-email.controller.js';
import { CustomerController } from './controllers/customer.controller.js';
import { BlockedEmail } from './entities/blocked-email.entity.js';
import { Customer } from './entities/customer.entity.js';
import { BlockedEmailService } from './services/blocked-email.service.js';
import { CustomerService } from './services/customer.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Customer, BlockedEmail])],
  controllers: [CustomerController, BlockedEmailController],
  providers: [CustomerService, BlockedEmailService],
  exports: [BlockedEmailService],
})
export class CustomerModule {}
