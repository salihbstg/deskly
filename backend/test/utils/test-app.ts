import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { configureApp } from '../../src/common/http-setup.js';
import { createTestDatabase } from './test-database.js';

/** AppModule'ü geçici veritabanı ve e-posta göndermeyen taşıyıcıyla açar. */
export async function createTestApp(
  controllers: Type[] = [],
  env: Record<string, string> = {},
) {
  const database = await createTestDatabase();
  // Aynı dosyada açılacak sonraki uygulama silinmiş veritabanını temel almasın.
  const baseUrl = process.env.DATABASE_URL!;
  // Cloudinary sahtedir (fake-cloudinary.ts); gerçek anahtar kullanılmaz.
  const tempDir = await mkdtemp(join(tmpdir(), 'deskly-test-uploads-'));
  Object.assign(process.env, {
    DATABASE_URL: database.url,
    JWT_SECRET: 'test-secret-test-secret-test-secret-1234',
    EMAIL_TRANSPORT: 'test',
    RESEND_API_KEY: '',
    OUTBOX_WORKER_ENABLED: 'false',
    TICKET_AUTO_CLOSE_ENABLED: 'false',
    UPLOAD_TMP_DIR: tempDir,
    CLOUDINARY_CLOUD_NAME: 'test-cloud',
    CLOUDINARY_API_KEY: 'test-key',
    CLOUDINARY_API_SECRET: 'test-secret',
    STORAGE_ENV: 'test',
    STORAGE_CLEANUP_MODE: 'dry-run',
    STORAGE_INSTALLATION_ID: '11111111-2222-4333-8444-555555555555',
    STORAGE_CLEANUP_MAX_DELETES: '',
    STORAGE_CLEANUP_MAX_DELETE_RATIO: '',
    TRUST_PROXY: '',
    CORS_ORIGINS: '',
    OBSERVE_ENABLED: 'false',
    ...env,
  });
  const { AppModule } = await import('../../src/app.module.js');
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
    controllers,
  }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  // main.ts ile aynı HTTP ayarları.
  configureApp(app);
  await app.init();

  return {
    app,
    tempDir,
    db: database.dataSource,
    async close() {
      await app.close();
      await database.drop();
      process.env.DATABASE_URL = baseUrl;
      await rm(tempDir, { recursive: true, force: true });
    },
  };
}
