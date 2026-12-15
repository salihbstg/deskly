import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { RateLimitService } from '../src/common/rate-limit.js';
import {
  MAIL_TRANSPORT,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { AccountService } from '../src/security/services/account.service.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Context = Awaited<ReturnType<typeof createTestApp>>;

const APP_ORIGIN = 'https://deskly.example';
const PASSWORD = 'dogru-at-pil-zimba';

describe('Sistem genelindeki hesaplar (e2e)', () => {
  let context: Context;
  let seed: ReturnType<typeof seeder>;
  let mail: TestTransport;
  let ips = 0;

  beforeAll(async () => {
    context = await createTestApp([], {
      TRUST_PROXY: 'loopback',
      APP_URL: APP_ORIGIN,
    });
    seed = seeder(context);
    mail = context.app.get(MAIL_TRANSPORT, { strict: false });
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  const http = () => request(context.app.getHttpServer());
  /** Her istek ayrı IP'den gelir; IP sınırı testleri birbirine karışmaz. */
  const ip = () => `203.0.${Math.floor(++ips / 250)}.${ips % 250}`;
  const post = (path: string, headers: Record<string, string> = {}) =>
    http().post(path).set('X-Forwarded-For', ip()).set(headers);
  const csrf = { 'X-Deskly-CSRF': '1' };
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const me = (token: string) =>
    http().get('/auth/account/me').set(bearer(token));
  const address = () => `a${randomUUID()}@x.com`;
  const cookieOf = (res: request.Response) =>
    (res.headers['set-cookie'] as unknown as string[] | undefined)?.[0].split(
      ';',
    )[0];
  const accounts = (email: string) =>
    seed.sql('SELECT * FROM accounts WHERE email=$1', [email]);

  /** Bekleyen bildirimleri gönderir ve adresin son bağlantısını döner. */
  const linkFor = async (email: string, path: string) => {
    await context.app.get(OutboxWorker, { strict: false }).processDue();
    const message = mail.sent.filter((m) => m.to === email).at(-1);
    const match = message?.text.match(
      new RegExp(`${APP_ORIGIN}${path}#token=([\\w-]+)`),
    );
    return match?.[1];
  };
  const enqueue = (email: string, allowSetup: boolean) =>
    context.app
      .get(AccountService, { strict: false })
      .enqueueLink(email, allowSetup);
  const setupToken = async (email: string) => {
    await enqueue(email, true);
    return (await linkFor(email, '/account/setup'))!;
  };
  const resetToken = async (email: string) => {
    await enqueue(email, false);
    return (await linkFor(email, '/account/reset-password'))!;
  };

  const register = async (email = address()) => {
    const res = await post('/auth/account/setup', csrf)
      .send({ token: await setupToken(email), password: PASSWORD })
      .expect(201);
    return {
      email,
      access: res.body.accessToken as string,
      cookie: cookieOf(res)!,
    };
  };
  const login = (email: string, password = PASSWORD) =>
    post('/auth/account/sessions', csrf).send({ email, password });
  const refresh = (cookie: string) =>
    post('/auth/refresh', { ...csrf, Cookie: cookie }).send({
      type: 'account',
    });

  it('doğrulama isteği hesap açmaz ve yanıtı adresten bağımsızdır', async () => {
    const email = address();
    const first = await post('/auth/account/setup-requests')
      .send({ email: `  ${email.toUpperCase()} ` })
      .expect(202);
    await vi.waitFor(async () =>
      expect(
        await seed.sql(
          `SELECT company_id, type FROM email_notifications WHERE recipient_email=$1`,
          [email],
        ),
      ).toEqual([{ company_id: null, type: 'ACCOUNT_SETUP' }]),
    );
    expect(await accounts(email)).toEqual([]);

    const unknownReset = await post('/auth/account/password-reset-requests')
      .send({ email: address() })
      .expect(202);
    const known = await register();
    const knownReset = await post('/auth/account/password-reset-requests')
      .send({ email: known.email })
      .expect(202);
    expect(unknownReset.body).toEqual(knownReset.body);
    expect(first.body.message).toBeDefined();
  });

  it('parola yalnızca adrese gönderilen bağlantıyla belirlenir', async () => {
    const email = address();
    await post('/auth/account/setup', csrf)
      .send({ token: 'uydurma-token-uydurma-token', password: PASSWORD })
      .expect(401)
      .expect((res) => expect(res.body.code).toBe('VERIFICATION_LINK_INVALID'));
    const token = await setupToken(email);
    await post('/auth/account/setup', csrf)
      .send({ token, password: 'kisa' })
      .expect(400);
    // Kurulum bağlantısı sıfırlamada kullanılamaz.
    await post('/auth/account/password-resets')
      .send({ token, password: PASSWORD })
      .expect(401);
    await post('/auth/account/setup', csrf)
      .send({ token, password: PASSWORD })
      .expect(201);
    await post('/auth/account/setup', csrf)
      .send({ token, password: 'baska-bir-parola' })
      .expect(401);

    const [account] = await accounts(email);
    expect(account.password_hash).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect(account.password_hash).not.toContain(PASSWORD);
    expect(account.email_verified_at).toBeInstanceOf(Date);
  });

  it('süresi dolmuş bağlantı reddedilir', async () => {
    const email = address();
    const token = await setupToken(email);
    await seed.sql(
      `UPDATE email_verifications SET expires_at=now(), created_at=now() - interval '1 hour' WHERE email=$1`,
      [email],
    );
    await post('/auth/account/setup', csrf)
      .send({ token, password: PASSWORD })
      .expect(401);
    expect(await accounts(email)).toEqual([]);
  });

  it('aynı adresin iki bağlantısı aynı anda tek hesap açar', async () => {
    const email = address();
    const first = await setupToken(email);
    const second = await setupToken(email);
    expect(first).not.toBe(second);
    // Yeni bağlantı eskisini geçersiz kıldığından ikisi de elle açılır.
    await seed.sql(
      `UPDATE email_verifications SET expires_at=now() + interval '10 minutes' WHERE email=$1`,
      [email],
    );
    const results = await Promise.all(
      [first, second].map((token) =>
        post('/auth/account/setup', csrf).send({ token, password: PASSWORD }),
      ),
    );
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      201, 401,
    ]);
    expect(await accounts(email)).toHaveLength(1);
  });

  it('giriş büyük/küçük harfe bakmaz; hatalar aynı yanıtı verir', async () => {
    const { email } = await register();
    const ok = await login(email.toUpperCase()).expect(201);
    await me(ok.body.accessToken)
      .expect(200)
      .expect((res) =>
        expect(res.body).toEqual({
          type: 'ACCOUNT',
          accountId: expect.any(String),
          email,
        }),
      );

    const wrong = await login(email, 'yanlis-parola-123').expect(401);
    const unknown = await login(address()).expect(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.body.message).toBe(wrong.body.message);

    await seed.sql('UPDATE accounts SET is_active=false WHERE email=$1', [
      email,
    ]);
    await login(email).expect(401);
    await me(ok.body.accessToken).expect(401);
  });

  it('aynı adrese parola denemesi sınırlıdır', async () => {
    const email = address();
    for (let i = 0; i < 10; i++) {
      await login(email, 'yanlis-parola-123').expect(401);
    }
    await login(email, 'yanlis-parola-123').expect(429);
  });

  it('oturum yenilenir, listelenir ve çıkışla kapanır', async () => {
    const { access, cookie, email } = await register();
    const renewed = await refresh(cookie).expect(200);
    await me(renewed.body.accessToken).expect(200);

    await login(email).expect(201);
    const list = await http()
      .get('/auth/sessions')
      .set(bearer(access))
      .expect(200);
    expect(list.body).toHaveLength(2);

    await http().delete('/auth/sessions').set(bearer(access)).expect(204);
    await me(access).expect(401);
    await refresh(cookieOf(renewed)!).expect(401);
  });

  it('sıfırlama eski oturumları kapatır, bağlantı tek kullanımlıktır', async () => {
    const { email, access, cookie } = await register();
    const token = await resetToken(email);
    const next = 'yepyeni-bir-parola';
    await post('/auth/account/password-resets')
      .send({ token, password: next })
      .expect(204);

    await me(access).expect(401);
    await refresh(cookie).expect(401);
    await login(email).expect(401);
    await login(email, next).expect(201);
    await post('/auth/account/password-resets')
      .send({ token, password: 'ucuncu-bir-parola' })
      .expect(401);
  });

  it('aynı anda kullanılan iki sıfırlama bağlantısının biri geçer', async () => {
    const { email } = await register();
    for (let round = 0; round < 5; round++) {
      const first = await resetToken(email);
      const second = await resetToken(email);
      await seed.sql(
        `UPDATE email_verifications SET expires_at=now() + interval '10 minutes'
         WHERE email=$1 AND consumed_at IS NULL`,
        [email],
      );
      const results = await Promise.all(
        [first, second].map((token) =>
          post('/auth/account/password-resets').send({
            token,
            password: PASSWORD,
          }),
        ),
      );
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        204, 401,
      ]);
      context.app.get(RateLimitService, { strict: false })['windows'].clear();
    }
  });

  it('mevcut hesaba kurulum isteği sıfırlama bağlantısı gönderir', async () => {
    const { email } = await register();
    await enqueue(email, true);
    expect(await linkFor(email, '/account/reset-password')).toBeDefined();
    expect(await accounts(email)).toHaveLength(1);
  });

  it('hesap oturumu hiçbir şirket verisine erişemez', async () => {
    const company = await seed.company();
    const email = address();
    await seed.user(company.id, 'EMPLOYEE', email);
    await seed.sql(
      `INSERT INTO customers(company_id,email,full_name) VALUES ($1,$2,'C')`,
      [company.id, email],
    );
    const ticket = await seed.ticket(company.id, null);
    const { access } = await register(email);

    for (const path of [
      '/me',
      '/tickets',
      '/users',
      '/customers',
      '/categories',
      `/companies/${company.id}`,
      `/tickets/${ticket.id}`,
      `/tickets/${ticket.id}/messages`,
    ]) {
      const res = await http().get(path).set(bearer(access));
      expect([path, res.status]).toEqual([path, 403]);
    }
    await http()
      .post('/tickets')
      .set(bearer(access))
      .send({ companyId: company.id, subject: 'x', content: 'y' })
      .expect(403);
    // Aynı adresteki üyelikler bağlanmaz.
    expect(
      await seed.sql('SELECT account_id FROM users WHERE email=$1', [email]),
    ).toEqual([{ account_id: null }]);
  });

  it('personel oturumu hesap uçlarına giremez', async () => {
    const company = await seed.company();
    await http().get('/auth/account/me').set(company.auth).expect(403);
    await http().get('/auth/account/me').expect(401);
  });
  it('ticket hedefi bağlantıyla taşınır ve yalnızca kimliklerden oluşur', async () => {
    const email = address();
    const target = {
      type: 'staff',
      companyId: randomUUID(),
      ticketId: randomUUID(),
    };
    for (const bad of [
      { ...target, ticketId: 'https://kotu.example' },
      { ...target, type: 'guest' },
      'https://kotu.example',
    ]) {
      await post('/auth/account/setup-requests')
        .send({ email, target: bad })
        .expect(400);
    }

    await post('/auth/account/setup-requests')
      .send({ email, target: { ...target, url: 'https://kotu.example' } })
      .expect(202);
    const token = await vi.waitFor(async () => {
      const found = await linkFor(email, '/account/setup');
      expect(found).toBeDefined();
      return found!;
    });
    const setup = await post('/auth/account/setup', csrf)
      .send({ token, password: PASSWORD })
      .expect(201);
    expect(setup.body.target).toEqual(target);

    await post('/auth/account/password-reset-requests')
      .send({ email, target })
      .expect(202);
    const reset = await vi.waitFor(async () => {
      const found = await linkFor(email, '/account/reset-password');
      expect(found).toBeDefined();
      return found!;
    });
    const res = await post('/auth/account/password-resets')
      .send({ token: reset, password: PASSWORD })
      .expect(200);
    expect(res.body).toEqual({ target });
  });
});
