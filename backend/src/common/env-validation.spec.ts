import { assertProductionEnv } from './env-validation.js';

const production = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://user:password@db:5432/deskly',
  JWT_SECRET: 'x'.repeat(32),
  EMAIL_TRANSPORT: 'resend',
  RESEND_API_KEY: 'unit-test-key',
  EMAIL_FROM: 'Deskly <no-reply@example.com>',
  APP_URL: 'https://deskly.example.com',
  STORAGE_ENV: 'production',
  STORAGE_INSTALLATION_ID: '11111111-2222-4333-8444-555555555555',
  CLOUDINARY_CLOUD_NAME: 'unit-cloud',
  CLOUDINARY_API_KEY: 'unit-key',
  CLOUDINARY_API_SECRET: 'unit-secret',
};
const required = Object.keys(production).filter((k) => k !== 'NODE_ENV');

describe('assertProductionEnv', () => {
  it.each([
    {},
    { APP_URL: 'https://example.com/destek' },
    { EMAIL_FROM: 'no-reply@example.com' },
    { DATABASE_URL: 'postgresql://db/deskly' },
    { STORAGE_ENV: 'staging' },
    { STORAGE_ENV: 'eu-prod-2' },
  ])('geçerli production yapılandırmasını kabul eder: %o', (override) => {
    expect(() =>
      assertProductionEnv({ ...production, ...override }),
    ).not.toThrow();
  });

  it.each(required)('%s eksik veya boşsa reddeder', (name) => {
    for (const value of [undefined, '', '   ']) {
      expect(() =>
        assertProductionEnv({ ...production, [name]: value }),
      ).toThrow(`- ${name} `);
    }
  });

  it.each([
    ['EMAIL_TRANSPORT', 'test'],
    ['EMAIL_TRANSPORT', 'smtp'],
    ['EMAIL_TRANSPORT', 'Resend'],
    ['APP_URL', 'http://deskly.example.com'],
    ['APP_URL', 'http://localhost:3000'],
    ['APP_URL', 'https://'],
    ['APP_URL', 'https:deskly.example.com'],
    ['APP_URL', 'https://deskly.example.com/'],
    ['APP_URL', 'https://deskly.example.com?a=1'],
    ['APP_URL', 'https://deskly.example.com#a'],
    ['APP_URL', 'https://user:pass@deskly.example.com'],
    ['APP_URL', ' https://deskly.example.com'],
    ['EMAIL_FROM', 'Deskly'],
    ['STORAGE_ENV', 'development'],
    ['STORAGE_ENV', 'Production'],
    ['STORAGE_ENV', '../prod'],
    ['STORAGE_INSTALLATION_ID', 'not-a-uuid'],
    ['JWT_SECRET', 'x'.repeat(31)],
    ['DATABASE_URL', 'mysql://db/deskly'],
  ])('geçersiz %s reddedilir: %s', (name, value) => {
    expect(() => assertProductionEnv({ ...production, [name]: value })).toThrow(
      `- ${name} `,
    );
  });

  it('tüm hataları birlikte bildirir, değerleri yazmaz', () => {
    let message = '';
    try {
      assertProductionEnv({
        ...production,
        JWT_SECRET: 'kisa-gizli-deger',
        APP_URL: 'http://gizli.example.com',
      });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('JWT_SECRET');
    expect(message).toContain('APP_URL');
    expect(message).not.toContain('gizli');
  });

  it.each([undefined, '', 'development', 'test'])(
    'NODE_ENV=%s iken hiçbir şey zorunlu değildir',
    (NODE_ENV) => {
      expect(() =>
        assertProductionEnv({ NODE_ENV, STORAGE_ENV: 'development' }),
      ).not.toThrow();
    },
  );

  it.each(['prod', 'Production', ' production'])(
    'yanlış yazılmış NODE_ENV=%s reddedilir',
    (NODE_ENV) => {
      expect(() => assertProductionEnv({ ...production, NODE_ENV })).toThrow(
        'NODE_ENV',
      );
    },
  );
});

describe('AppModule açılışı', () => {
  afterEach(() => vi.unstubAllEnvs());

  // Tüm anahtarlar verildiği için yerel .env sonucu değiştiremez.
  it.each([
    ['EMAIL_TRANSPORT', ''],
    ['EMAIL_TRANSPORT', 'test'],
    ['APP_URL', ''],
    ['STORAGE_ENV', ''],
    ['STORAGE_ENV', 'development'],
    ['CLOUDINARY_API_SECRET', ''],
    ['STORAGE_INSTALLATION_ID', 'gecersiz'],
  ])(
    'production’da %s="%s" ile başlamaz',
    async (name, value) => {
      for (const [key, set] of Object.entries(production)) {
        vi.stubEnv(key, key === name ? value : set);
      }
      vi.resetModules();
      await expect(import('../app.module.js')).rejects.toThrow(`- ${name} `);
    },
    30_000,
  );
});
