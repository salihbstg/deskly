import {
  MAIL_TRANSPORT,
  ResendTransport,
} from '../src/email/mail/mail-transport.js';
import { createTestApp } from './utils/test-app.js';

// Anahtarlar sahtedir; outbox kapalıdır, dış istek çıkmaz.
const PRODUCTION = {
  NODE_ENV: 'production',
  EMAIL_TRANSPORT: 'resend',
  RESEND_API_KEY: 'test-key-not-real',
  EMAIL_FROM: 'Deskly <no-reply@example.com>',
  APP_URL: 'https://deskly.example.com',
  STORAGE_ENV: 'production',
};

describe('production yapılandırması', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('geçerli ayarlarla uygulama açılır ve Resend taşıyıcısını seçer', async () => {
    const context = await createTestApp([], PRODUCTION);
    try {
      expect(context.app.get(MAIL_TRANSPORT)).toBeInstanceOf(ResendTransport);
    } finally {
      await context.close();
    }
  }, 60_000);

  it('STORAGE_ENV=development ile uygulama açılmaz', async () => {
    // Diğer her şey geçerlidir; açılış DB'ye bağlanmadan durur.
    const env = {
      ...PRODUCTION,
      STORAGE_ENV: 'development',
      DATABASE_URL: 'postgres://unused/deskly',
      JWT_SECRET: 'x'.repeat(32),
      STORAGE_INSTALLATION_ID: '11111111-2222-4333-8444-555555555555',
      CLOUDINARY_CLOUD_NAME: 'test-cloud',
      CLOUDINARY_API_KEY: 'test-key',
      CLOUDINARY_API_SECRET: 'test-secret',
    };
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    vi.resetModules();

    await expect(import('../src/app.module.js')).rejects.toThrow(
      '- STORAGE_ENV ',
    );
  });
});
