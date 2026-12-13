import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EmailNotification } from './entities/email-notification.entity.js';
import { EmailVerification } from './entities/email-verification.entity.js';
import { createMailTransport, MAIL_TRANSPORT } from './mail/mail-transport.js';
import { NotificationService } from './services/notification.service.js';
import { OutboxWorker } from './services/outbox.worker.js';
import { TokenService } from './services/token.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([EmailNotification, EmailVerification])],
  providers: [
    TokenService,
    NotificationService,
    OutboxWorker,
    {
      provide: MAIL_TRANSPORT,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        createMailTransport((key) => config.get<string>(key)),
    },
  ],
  exports: [TokenService, NotificationService],
})
export class EmailModule {}
