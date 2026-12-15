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
import { CustomerModule } from '../customer/customer.module.js';
import { EmailModule } from '../email/email.module.js';
import { Ticket } from '../ticket/entities/ticket.entity.js';
import { User } from '../user/entities/user.entity.js';
import { MembershipController } from './controllers/membership.controller.js';
import { AccountController } from './controllers/account.controller.js';
import { AuthController } from './controllers/auth.controller.js';
import { MeController } from './controllers/me.controller.js';
import { TicketAccessController } from './controllers/ticket-access.controller.js';
import { SessionController } from './controllers/session.controller.js';
import { Account } from './entities/account.entity.js';
import { AuthSession } from './entities/auth-session.entity.js';
import { RefreshToken } from './entities/refresh-token.entity.js';
import { AuthGuard } from './guards/auth.guard.js';
import { AccountService } from './services/account.service.js';
import { AccountEmailService } from './services/account-email.service.js';
import { MembershipService } from './services/membership.service.js';
import { AuthService } from './services/auth.service.js';
import { SessionService } from './services/session.service.js';
import { SessionCookies } from './session-cookies.js';
import { TicketAccessService } from './services/ticket-access.service.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      User,
      Customer,
      Company,
      Ticket,
      BlockedEmail,
      AuthSession,
      RefreshToken,
      Account,
    ]),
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
          signOptions: { expiresIn: '15m', algorithm: 'HS256' },
          verifyOptions: { algorithms: ['HS256'] },
        };
      },
    }),
    EmailModule,
    CustomerModule,
    RateLimitModule,
  ],
  controllers: [
    AuthController,
    TicketAccessController,
    SessionController,
    AccountController,
    MeController,
    MembershipController,
  ],
  providers: [
    AuthService,
    TicketAccessService,
    AccountService,
    AccountEmailService,
    MembershipService,
    SessionService,
    SessionCookies,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class SecurityModule {}
