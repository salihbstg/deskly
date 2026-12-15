import request from 'supertest';
import { createTestApp } from './utils/test-app.js';

type Context = Awaited<ReturnType<typeof createTestApp>>;

/** Sınır: route ve IP başına 15 dakikada 10 istek. */
const hit = (context: Context, forwarded?: string) => {
  const req = request(context.app.getHttpServer()).post(
    '/auth/ticket-access-sessions',
  );
  if (forwarded) req.set('X-Forwarded-For', forwarded);
  return req.send({}).then((r) => r.status);
};
const exhaust = async (context: Context, header: (i: number) => string) => {
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) statuses.push(await hit(context, header(i)));
  return statuses;
};

describe('Proxy yapılandırılmamış (e2e)', () => {
  let context: Context;

  beforeAll(async () => {
    context = await createTestApp();
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  it('sahte X-Forwarded-For sınırı atlatamaz', async () => {
    const statuses = await exhaust(context, (i) => `203.0.113.${i}`);
    expect(statuses.slice(0, 10)).not.toContain(429);
    expect(statuses[10]).toBe(429);
  });

  it('yanıtlar sunucu yazılımını bildirmez', async () => {
    const res = await request(context.app.getHttpServer()).get('/me');
    expect(res.headers).not.toHaveProperty('x-powered-by');
  });

  it('CORS varsayılan olarak kapalı', async () => {
    const res = await request(context.app.getHttpServer())
      .options('/auth/ticket-access-sessions')
      .set('Origin', 'https://kotu.example')
      .set('Access-Control-Request-Method', 'POST');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('Güvenilen proxy (e2e)', () => {
  let context: Context;

  beforeAll(async () => {
    context = await createTestApp([], {
      TRUST_PROXY: 'loopback',
      CORS_ORIGINS: 'https://app.example',
    });
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  it('istemciler ayrı sayılır; eklenen sahte adresler işe yaramaz', async () => {
    // Proxy gerçek istemci adresini sona ekler; öncekiler istemcinin iddiasıdır.
    const spoofed = await exhaust(
      context,
      (i) => `203.0.113.${i}, 198.51.100.7`,
    );
    expect(spoofed[10]).toBe(429);
    expect(await hit(context, '198.51.100.8')).not.toBe(429);
    expect(await hit(context, '198.51.100.7')).toBe(429);
  });

  it('yalnızca izinli origin CORS alır', async () => {
    const preflight = (origin: string) =>
      request(context.app.getHttpServer())
        .options('/tickets')
        .set('Origin', origin)
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'x-verification-token');
    const allowed = await preflight('https://app.example');
    expect(allowed.headers['access-control-allow-origin']).toBe(
      'https://app.example',
    );
    expect(allowed.headers['access-control-allow-headers']).toBe(
      'x-verification-token',
    );
    const denied = await preflight('https://kotu.example');
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();
  });
});
