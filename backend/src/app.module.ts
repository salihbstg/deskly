import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { DatabaseErrorFilter } from './common/database-error.filter.js';
import { ApiExceptionFilter } from './common/errors/api-exception.filter.js';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CompanyModule } from './company/company.module.js';
import { UserModule } from './user/user.module.js';
import { CustomerModule } from './customer/customer.module.js';
import { CategoryModule } from './category/category.module.js';
import { TicketModule } from './ticket/ticket.module.js';
import { EmailModule } from './email/email.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { SecurityModule } from './security/security.module.js';
import { loadTelemetry, telemetryEnv } from './observability/telemetry.js';
import { assertProductionEnv } from './common/env-validation.js';

const telemetry = await loadTelemetry(telemetryEnv());
export const ObserveInstrument = telemetry.instrument;

const config = await ConfigModule.forRoot({
  isGlobal: true,
  envFilePath: '.env',
});
// .env yüklendikten sonra, hiçbir modül başlamadan. forRoot'un `validate`
// seçeneği ConfigService değerlerini açılıştaki haliyle dondurur.
assertProductionEnv(process.env);

@Module({
  imports: [
    // Varsayılan kapalı; bkz. OBSERVE_ENABLED.
    ...telemetry.imports,
    config,
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        url: configService.get<string>('DATABASE_URL'),
        autoLoadEntities: true,
        synchronize: false,
      }),
    }),
    CompanyModule,
    UserModule,
    CustomerModule,
    CategoryModule,
    TicketModule,
    EmailModule,
    ScheduleModule.forRoot(),
    SecurityModule,
  ],
  providers: [
    // Sonra kaydedilen önce denenir: genel filtre ilk sırada olmalı.
    { provide: APP_FILTER, useClass: ApiExceptionFilter },
    { provide: APP_FILTER, useClass: DatabaseErrorFilter },
  ],
})
export class AppModule {}
