import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { RateLimitService } from '../src/common/rate-limit.js';
import {
  MAIL_TRANSPORT,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Parolasız giriş ve Company (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let transport: TestTransport;
  let worker: OutboxWorker;

  beforeAll(async () => {
    context = await createTestApp();
    transport = context.app.get(MAIL_TRANSPORT, { strict: false });
    worker = context.app.get(OutboxWorker, { strict: false });
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    const limiter = context.app.get(RateLimitService, { strict: false });
    limiter['windows'].clear();
    transport.sent.length = 0;
    await context.db.query('DELETE FROM email_notifications');
  });

  const http = () => request(context.app.getHttpServer());
  const sql = (query: string, params: unknown[] = []) =>
    context.db.query(query, params);

  let sequence = 0;
  /** Doğrulanmış yeni bir hesap. */
  const account = (email = `founder${++sequence}@x.com`) =>
    seeder(context).account(email);
  const register = (auth: Record<string, string>, body: object) =>
    http().post('/companies').set(auth).send(body);
  const createCompany = async () => {
    const { email, auth } = await account();
    const res = await register(auth, {
      name: 'Acme',
      founder: { fullName: 'F' },
    }).expect(201);
    return { id: res.body.id as string, email, founder: res.body.founder };
  };
  const addUser = async (companyId: string, email: string) =>
    sql(
      `INSERT INTO users(company_id,email,full_name,role) VALUES ($1,$2,'E','EMPLOYEE')`,
      [companyId, email],
    );
  const addCustomer = async (companyId: string, email: string) =>
    sql(
      `INSERT INTO customers(company_id,email,full_name) VALUES ($1,$2,'C')`,
      [companyId, email],
    );
  const notifications = () => sql('SELECT * FROM email_notifications');

  /** Yanıttan sonra yazılan outbox kaydını bekler. */
  const requestLink = async (
    type: 'staff' | 'customer',
    companyId: string,
    email: string,
  ) => {
    const before = (await notifications()).length;
    await http()
      .post(`/auth/${type}/login-requests`)
      .send({ companyId, email })
      .expect(202);
    await vi.waitFor(async () =>
      expect(await notifications()).toHaveLength(before + 1),
    );
  };
  const lastToken = () =>
    transport.sent.at(-1)!.text.match(/token=([\w-]+)/)![1];
  const login = async (
    type: 'staff' | 'customer',
    companyId: string,
    email: string,
  ) => {
    await requestLink(type, companyId, email);
    await worker.processDue();
    const res = await http()
      .post(`/auth/${type}/sessions`)
      .send({ token: lastToken() })
      .expect(201);
    return res.body.accessToken as string;
  };
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  describe('POST /companies', () => {
    it('Founder hesaba bağlı oluşur; adresi istekten alınmaz', async () => {
      const { id, email, auth } = await account();
      const res = await register(auth, {
        name: 'Acme',
        founder: { fullName: 'Ada', email: 'baskasi@x.com' },
        accountId: '00000000-0000-4000-8000-000000000000',
      }).expect(201);
      expect(res.body.founder).toEqual({
        id: expect.any(String),
        email,
        fullName: 'Ada',
      });
      expect(
        await sql(
          'SELECT role, email, account_id FROM users WHERE company_id=$1',
          [res.body.id],
        ),
      ).toEqual([{ role: 'FOUNDER', email, account_id: id }]);
    });

    it('doğrulanmış hesap oturumu olmadan şirket açılamaz', async () => {
      const body = { name: 'Oturumsuz', founder: { fullName: 'F' } };
      await register({}, body).expect(401);

      const owner = await createCompany();
      const staff = await login('staff', owner.id, owner.email);
      await register(bearer(staff), body).expect(403);

      const { id, auth } = await account();
      await sql('UPDATE accounts SET is_active=false WHERE id=$1', [id]);
      await register(auth, body).expect(401);

      expect(
        await sql(`SELECT 1 FROM companies WHERE name='Oturumsuz'`),
      ).toHaveLength(0);
    });

    it('aynı hesap ikinci bir şirket açabilir', async () => {
      const { id, auth } = await account();
      const body = { name: 'Acme', founder: { fullName: 'F' } };
      const first = await register(auth, body).expect(201);
      const second = await register(auth, body).expect(201);
      expect(second.body.id).not.toBe(first.body.id);
      expect(
        await sql('SELECT company_id FROM users WHERE account_id=$1', [id]),
      ).toHaveLength(2);
    });

    it('aynı adresteki başka üyelikler bağlanmaz', async () => {
      const email = 'eski@x.com';
      const other = await createCompany();
      await addUser(other.id, email);
      await addCustomer(other.id, email);
      const { auth } = await account(email);
      await register(auth, {
        name: 'Yeni',
        founder: { fullName: 'F' },
      }).expect(201);
      expect(
        await sql(
          'SELECT account_id FROM users WHERE company_id=$1 AND email=$2',
          [other.id, email],
        ),
      ).toEqual([{ account_id: null }]);
    });

    it('kurucu bilgisi olmadan 400', async () => {
      const { auth } = await account();
      await register(auth, { name: 'Acme' }).expect(400);
    });

    it('Founder yazılamazsa şirket de geri alınır', async () => {
      await sql(`CREATE FUNCTION test_fail() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'test'; END $$`);
      await sql(`CREATE TRIGGER test_fail BEFORE INSERT ON users
        FOR EACH ROW EXECUTE FUNCTION test_fail()`);
      try {
        const { auth } = await account();
        await register(auth, {
          name: 'Rollback',
          founder: { fullName: 'F' },
        }).expect(500);
      } finally {
        await sql('DROP TRIGGER test_fail ON users');
        await sql('DROP FUNCTION test_fail()');
      }
      expect(
        await sql(`SELECT 1 FROM companies WHERE name='Rollback'`),
      ).toHaveLength(0);
    });

    it('IP başına sınır uygular', async () => {
      for (let i = 0; i < 5; i++) await createCompany();
      const { auth } = await account();
      await register(auth, {
        name: 'a',
        founder: { fullName: 'F' },
      }).expect(429);
    });
  });

  describe('giriş', () => {
    it('bağlantı tek kullanımlıktır ve yalnızca hash saklanır', async () => {
      const company = await createCompany();
      await requestLink('staff', company.id, company.email.toUpperCase());
      await worker.processDue();
      const token = lastToken();

      const rows = await sql(
        'SELECT token_hash FROM email_verifications WHERE company_id=$1',
        [company.id],
      );
      expect(rows[0].token_hash).not.toContain(token);
      const [sent] = await notifications();
      expect(sent).toMatchObject({ status: 'SENT', attempts: 1 });

      await http().post('/auth/staff/sessions').send({ token }).expect(201);
      await http().post('/auth/staff/sessions').send({ token }).expect(401);
    });

    it('eşzamanlı iki tüketimden yalnızca biri başarılıdır', async () => {
      const company = await createCompany();
      await requestLink('staff', company.id, company.email);
      await worker.processDue();
      const token = lastToken();
      const results = await Promise.all(
        [1, 2, 3, 4].map(() =>
          http().post('/auth/staff/sessions').send({ token }),
        ),
      );
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        201, 401, 401, 401,
      ]);
    });

    it('bilinmeyen hesap aynı yanıtı alır ve kayıt oluşmaz', async () => {
      const company = await createCompany();
      const send = (email: string) =>
        http()
          .post('/auth/staff/login-requests')
          .send({ companyId: company.id, email });
      const unknown = await send('yok@x.com');
      expect(unknown.status).toBe(202);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(await notifications()).toHaveLength(0);
      const known = await send(company.email);
      expect(known.status).toBe(202);
      expect(known.body).toEqual(unknown.body);
    });

    it('var olmayan hesap için de e-posta başına sınır uygular', async () => {
      const company = await createCompany();
      const send = () =>
        http()
          .post('/auth/staff/login-requests')
          .send({ companyId: company.id, email: 'yok@x.com' });
      for (let i = 0; i < 3; i++) expect((await send()).status).toBe(202);
      expect((await send()).status).toBe(429);
    });

    it('süresi dolmuş token reddedilir', async () => {
      const company = await createCompany();
      await requestLink('staff', company.id, company.email);
      await worker.processDue();
      await sql(
        `UPDATE email_verifications SET created_at = now() - interval '1 hour',
           expires_at = now() - interval '1 second' WHERE company_id=$1`,
        [company.id],
      );
      await http()
        .post('/auth/staff/sessions')
        .send({ token: lastToken() })
        .expect(401);
    });

    it('token başka amaçla kullanılamaz ve harcanmaz', async () => {
      const company = await createCompany();
      await requestLink('staff', company.id, company.email);
      await worker.processDue();
      const token = lastToken();
      await http().post('/auth/customer/sessions').send({ token }).expect(401);
      await http().post('/auth/staff/sessions').send({ token }).expect(201);
    });

    it('yeni bağlantı gönderilince eskisi geçersizleşir', async () => {
      const company = await createCompany();
      await requestLink('staff', company.id, company.email);
      await worker.processDue();
      const first = lastToken();
      await requestLink('staff', company.id, company.email);
      await worker.processDue();
      await http()
        .post('/auth/staff/sessions')
        .send({ token: first })
        .expect(401);
      await http()
        .post('/auth/staff/sessions')
        .send({ token: lastToken() })
        .expect(201);
    });
  });

  describe('outbox', () => {
    it('hatada tekrar dener, 5. denemede FAILED yapar, token loglamaz', async () => {
      const company = await createCompany();
      await requestLink('staff', company.id, company.email);
      const spy = vi
        .spyOn(transport, 'send')
        .mockImplementation((message) =>
          Promise.reject(new Error(`boom ${message.text}`)),
        );
      try {
        for (let attempt = 1; attempt <= 5; attempt++) {
          await worker.processDue();
          const [row] = await notifications();
          expect(row.attempts).toBe(attempt);
          expect(row.status).toBe(attempt < 5 ? 'PENDING' : 'FAILED');
          expect(row.last_error).toContain('token=[token]');
          await sql(
            `UPDATE email_notifications SET next_attempt_at = now() WHERE status='PENDING'`,
          );
        }
      } finally {
        spy.mockRestore();
      }
    });

    it('bekleme süresi dolmadan tekrar denemez', async () => {
      const company = await createCompany();
      await requestLink('staff', company.id, company.email);
      const spy = vi
        .spyOn(transport, 'send')
        .mockRejectedValue(new Error('boom'));
      await worker.processDue();
      await worker.processDue();
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRestore();
    });

    it('eşzamanlı işçiler aynı e-postayı iki kez göndermez', async () => {
      const company = await createCompany();
      await requestLink('staff', company.id, company.email);
      await Promise.all([
        worker.processDue(),
        worker.processDue(),
        worker.processDue(),
      ]);
      expect(transport.sent).toHaveLength(1);
    });

    it('token süresinden eski giriş isteği gönderilmez', async () => {
      const company = await createCompany();
      await requestLink('staff', company.id, company.email);
      await sql(
        `UPDATE email_notifications SET created_at = now() - interval '1 hour'`,
      );
      await worker.processDue();
      expect(transport.sent).toHaveLength(0);
      expect((await notifications())[0].status).toBe('FAILED');
    });
  });

  describe('yetkilendirme', () => {
    it('token olmadan veya sahte token ile 401', async () => {
      const company = await createCompany();
      await http().get(`/companies/${company.id}`).expect(401);
      const forged = await new JwtService({
        secret: 'x'.repeat(40),
      }).signAsync({
        sub: company.founder.id,
        companyId: company.id,
        type: 'staff',
      });
      await http()
        .get(`/companies/${company.id}`)
        .set(bearer(forged))
        .expect(401);
    });

    it('Founder yalnızca kendi şirketine erişir', async () => {
      const mine = await createCompany();
      const other = await createCompany();
      const auth = bearer(await login('staff', mine.id, mine.email));

      await http().get(`/companies/${mine.id}`).set(auth).expect(200);
      const list = await http().get('/companies').set(auth).expect(200);
      expect(list.body.data.map((c: { id: string }) => c.id)).toEqual([
        mine.id,
      ]);
      await http().get(`/companies/${other.id}`).set(auth).expect(404);
      await http()
        .patch(`/companies/${other.id}`)
        .set(auth)
        .send({ name: 'x' })
        .expect(404);
      await http().delete(`/companies/${other.id}`).set(auth).expect(404);
      await http()
        .patch(`/companies/${mine.id}`)
        .set(auth)
        .send({ name: 'Yeni' })
        .expect(200);
    });

    it('erişim modu RESTRICTED ve OPEN olabilir; SITE_ACCOUNT reddedilir', async () => {
      const company = await createCompany();
      const auth = bearer(await login('staff', company.id, company.email));
      const patch = (body: object) =>
        http().patch(`/companies/${company.id}`).set(auth).send(body);
      const stored = async () =>
        (
          await sql(
            'SELECT name, customer_access_mode AS mode FROM companies WHERE id=$1',
            [company.id],
          )
        )[0];

      for (const mode of ['OPEN', 'RESTRICTED', 'OPEN']) {
        await patch({ customerAccessMode: mode }).expect(200);
        expect((await stored()).mode).toBe(mode);
      }

      const res = await patch({
        name: 'Uygulanmamalı',
        customerAccessMode: 'SITE_ACCOUNT',
      }).expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(await stored()).toEqual({ name: 'Acme', mode: 'OPEN' });
    });

    it('Employee ve Customer şirket endpointlerinde 403', async () => {
      const company = await createCompany();
      await addUser(company.id, 'emp@x.com');
      await addCustomer(company.id, 'cus@x.com');
      for (const [type, email] of [
        ['staff', 'emp@x.com'],
        ['customer', 'cus@x.com'],
      ] as const) {
        const auth = bearer(await login(type, company.id, email));
        await http().get('/companies').set(auth).expect(403);
        await http().get(`/companies/${company.id}`).set(auth).expect(403);
      }
    });

    it('pasifleşen kullanıcı ve şirketin JWT’si hemen geçersizdir', async () => {
      const company = await createCompany();
      const auth = bearer(await login('staff', company.id, company.email));
      await sql('UPDATE users SET is_active=false WHERE company_id=$1', [
        company.id,
      ]);
      await http().get('/companies').set(auth).expect(401);
      await sql('UPDATE users SET is_active=true WHERE company_id=$1', [
        company.id,
      ]);
      await http().delete(`/companies/${company.id}`).set(auth).expect(204);
      await http().get('/companies').set(auth).expect(401);
    });
  });
});
