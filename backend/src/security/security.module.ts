import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MIN_JWT_SECRET_LENGTH } from '../common/env-validation.js';
import { RateLimitModule } from '../common/rate-limit.js';
import { Company } from '../company/entities/company.entity.js';
import { BlockedEmail } from '../customer/entities/blocked-email.entity.js';
import { Customer } from '../customer/entities/customer.entity.js';
import { EmailModule } from '../email/email.module.js';
import { Ticket } from '../ticket/entities/ticket.entity.js';
import { User } from '../user/entities/user.entity.js';
import { AuthController } from './controllers/auth.controller.js';
import { MeController } from './controllers/me.controller.js';
import { TicketAccessController } from './controllers/ticket-access.controller.js';
import { AuthGuard } from './guards/auth.guard.js';
import { AuthService } from './services/auth.service.js';
import { TicketAccessService } from './services/ticket-access.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, Customer, Company, Ticket, BlockedEmail]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.get<string>('JWT_SECRET');
        if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
          throw new Error(
            `JWT_SECRET en az ${MIN_JWT_SECRET_LENGTH} karakter olmalıdır.`,
          );
        }
        return {
          secret,
          signOptions: { expiresIn: '1h', algorithm: 'HS256' },
          verifyOptions: { algorithms: ['HS256'] },
        };
      },
    }),
    EmailModule,
    RateLimitModule,
  ],
  controllers: [AuthController, TicketAccessController, MeController],
  providers: [
    AuthService,
    TicketAccessService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class SecurityModule {}
