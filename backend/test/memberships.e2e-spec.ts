import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  MAIL_TRANSPORT,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { hashPassword } from '../src/security/password.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Context = Awaited<ReturnType<typeof createTestApp>>;
type Headers = Record<string, string>;

const APP_ORIGIN = 'https://deskly.example';
const PASSWORD = 'dogru-at-pil-zimba';

describe('Üyelik onayı, şirket bağlamı ve hesap e-postası (e2e)', () => {
  let context: Context;
  let seed: ReturnType<typeof seeder>;
  let mail: TestTransport;
  let ips = 0;
  let passwordHash: string;

  beforeAll(async () => {
    context = await createTestApp([], {
      TRUST_PROXY: 'loopback',
      APP_URL: APP_ORIGIN,
    });
    seed = seeder(context);
    mail = context.app.get(MAIL_TRANSPORT, { strict: false });
    passwordHash = await hashPassword(PASSWORD);
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  const http = () => request(context.app.getHttpServer());
  const ip = () => `203.0.${Math.floor(++ips / 250)}.${ips % 250}`;
  const get = (path: string, auth: Headers) =>
    http().get(path).set('X-Forwarded-For', ip()).set(auth);
  const post = (path: string, auth: Headers = {}) =>
    http().post(path).set('X-Forwarded-For', ip()).set(auth);
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const address = () => `m${randomUUID()}@x.com`;

  const account = async (email = address()) => {
    const created = await seed.account(email);
    await seed.sql('UPDATE accounts SET password_hash=$2 WHERE id=$1', [
      created.id,
      passwordHash,
    ]);
    return created;
  };
  const company = async (name = `Şirket ${randomUUID().slice(0, 8)}`) => {
    const created = await seed.company();
    await seed.sql('UPDATE companies SET name=$2 WHERE id=$1', [
      created.id,
      name,
    ]);
    return { ...created, name };
  };
  const customer = async (companyId: string, email: string) =>
    (
      await seed.sql(
        `INSERT INTO customers(company_id,email,full_name)
         VALUES ($1,$2,'C') RETURNING id`,
        [companyId, email],
      )
    )[0].id as string;
  const row = async (table: 'users' | 'customers', id: string) =>
    (await seed.sql(`SELECT * FROM ${table} WHERE id=$1`, [id]))[0];

  type Membership = { type: 'staff' | 'customer'; companyId: string };
  const claim = (auth: Headers, body: Membership, expected = 204) =>
    post('/auth/memberships/claims', auth).send(body).expect(expected);
  const contextFor = (auth: Headers, body: Membership) =>
    post('/auth/context', auth).send(body);
  const enter = async (auth: Headers, body: Membership) =>
    bearer(
      (await contextFor(auth, body).expect(200)).body.accessToken as string,
    );

  /** Personel ve müşteri üyeliği onaylanmış hesap. */
  const linked = async () => {
    const owner = await account();
    const [a, b] = [await company(), await company()];
    const userId = await seed.user(a.id, 'EMPLOYEE', owner.email);
    const customerId = await customer(b.id, owner.email);
    const staff = { type: 'staff' as const, companyId: a.id };
    const client = { type: 'customer' as const, companyId: b.id };
    await claim(owner.auth, staff);
    await claim(owner.auth, client);
    return { owner, a, b, userId, customerId, staff, client };
  };

  const changeToken = async (email: string) => {
    await context.app.get(OutboxWorker, { strict: false }).processDue();
    return mail.sent
      .filter((m) => m.to === email)
      .at(-1)
      ?.text.match(
        new RegExp(`${APP_ORIGIN}/account/email-change#token=([\\w-]+)`),
      )?.[1];
  };
  const requestChange = (auth: Headers, email: string, password = PASSWORD) =>
    post('/auth/account/email-change-requests', auth).send({ email, password });
  const confirm = (token: string) =>
    post('/auth/account/email-changes').send({ token });

  it('aynı adresli kayıtlar onaylanmadan bağlanmaz ve erişim vermez', async () => {
    const owner = await account();
    const a = await company('Acme');
    const userId = await seed.user(a.id, 'EMPLOYEE', owner.email);
    const customerId = await customer(a.id, owner.email);
    const staff = { type: 'staff' as const, companyId: a.id };

    const { body } = await get('/auth/memberships', owner.auth).expect(200);
    // Onay ekranı şirket adı ve üyelik türü dışında veri göstermez.
    expect(body).toEqual({
      memberships: [],
      pending: [
        { type: 'staff', companyId: a.id, companyName: 'Acme' },
        { type: 'customer', companyId: a.id, companyName: 'Acme' },
      ],
    });
    await contextFor(owner.auth, staff).expect(404);
    expect((await row('users', userId)).account_id).toBeNull();

    // Başkasının adresine ait kayıt onaylanamaz; account_id gövdeden alınmaz.
    const stranger = await account();
    await claim(stranger.auth, staff, 404);
    await post('/auth/memberships/claims', stranger.auth)
      .send({ ...staff, accountId: owner.id, email: owner.email })
      .expect(404);

    await claim(owner.auth, staff);
    await claim(owner.auth, staff);
    await post('/auth/memberships/declines', owner.auth)
      .send({ type: 'customer', companyId: a.id })
      .expect(204);
    const after = await get('/auth/memberships', owner.auth).expect(200);
    expect(after.body).toEqual({
      memberships: [
        {
          type: 'staff',
          companyId: a.id,
          companyName: 'Acme',
          role: 'EMPLOYEE',
        },
      ],
      pending: [],
    });
    expect(await row('customers', customerId)).toMatchObject({
      account_id: null,
      email: owner.email,
      is_active: true,
    });
  });

  it('bağlam token’ı yalnızca seçilen üyeliğin yetkisini taşır', async () => {
    const { owner, a, b, userId, customerId, staff, client } = await linked();
    const asStaff = await enter(owner.auth, staff);
    const asCustomer = await enter(owner.auth, client);

    expect((await get('/me', asStaff).expect(200)).body).toMatchObject({
      type: 'STAFF',
      userId,
      companyId: a.id,
    });
    expect((await get('/me', asCustomer).expect(200)).body).toMatchObject({
      type: 'CUSTOMER',
      customerId,
      companyId: b.id,
    });
    await get('/auth/memberships', asStaff).expect(403);
    await get('/me', owner.auth).expect(403);
    await get('/customers', asCustomer).expect(403);
    expect(
      (await row('customers', customerId)).email_verified_at,
    ).not.toBeNull();

    // Cihaz listesi ve tümünü kapatma hesap oturumlarını yönetir.
    const sessions = await get('/auth/sessions', asStaff).expect(200);
    expect(sessions.body).toEqual([expect.objectContaining({ current: true })]);
    await http()
      .delete('/auth/sessions')
      .set('X-Forwarded-For', ip())
      .set(asStaff)
      .expect(204);
    await get('/me', asStaff).expect(401);
    await get('/me', asCustomer).expect(401);
    await get('/auth/memberships', owner.auth).expect(401);
  });

  it('personel süresi dolunca parola istenir, müşteri bağlamı sürer', async () => {
    const { owner, staff, client } = await linked();
    const age = (days: number) =>
      seed.sql(
        `UPDATE auth_sessions SET created_at = now() - $2::int * interval '1 day'
         WHERE account_id=$1`,
        [owner.id, days],
      );
    await age(8);
    const denied = await contextFor(owner.auth, staff).expect(403);
    expect(denied.body.code).toBe('REAUTH_REQUIRED');
    await contextFor(owner.auth, client).expect(200);

    // Kullanılan bağlam boşta sayılmaz ama mutlak süreyi aşamaz.
    await seed.sql(
      `UPDATE auth_sessions SET staff_last_used_at = now() WHERE account_id=$1`,
      [owner.id],
    );
    await contextFor(owner.auth, staff).expect(200);
    await age(31);
    await contextFor(owner.auth, staff).expect(403);
  });

  it('iptal yalnızca o şirketi kapatır; hesap oturumu sürer', async () => {
    const { owner, a, b, userId, customerId, staff, client } = await linked();
    const asStaff = await enter(owner.auth, staff);
    const asCustomer = await enter(owner.auth, client);
    const legacy = await seed.bearer(customerId, b.id, 'customer');

    await http().delete(`/customers/${customerId}`).set(b.auth).expect(204);
    await get('/me', asCustomer).expect(401);
    await get('/me', legacy).expect(401);
    await contextFor(owner.auth, client).expect(404);
    await get('/me', asStaff).expect(200);
    await post(`/customers/${customerId}/activate`, b.auth).expect(200);
    // Eski token dirilmez, yenisi alınır.
    await get('/me', asCustomer).expect(401);
    await contextFor(owner.auth, client).expect(200);

    await http().delete(`/users/${userId}`).set(a.auth).expect(204);
    await get('/me', asStaff).expect(401);
    await contextFor(owner.auth, staff).expect(404);
    const list = await get('/auth/memberships', owner.auth).expect(200);
    expect(list.body.memberships).toEqual([expect.objectContaining(client)]);
  });

  it('şirketin yaptığı adres değişikliği hesap bağını kaldırır', async () => {
    const { owner, b, customerId, client } = await linked();
    const asCustomer = await enter(owner.auth, client);
    const next = address();
    await http()
      .patch(`/customers/${customerId}`)
      .set(b.auth)
      .send({ email: next })
      .expect(200);
    await context.app.get(OutboxWorker, { strict: false }).processDue();
    const token = mail.sent
      .filter((m) => m.to === next)
      .at(-1)!
      .text.match(/email-change#token=([\w-]+)/)![1];
    await post('/auth/email-change-confirmations').send({ token }).expect(204);

    expect(await row('customers', customerId)).toMatchObject({
      email: next,
      account_id: null,
    });
    await get('/me', asCustomer).expect(401);
    await contextFor(owner.auth, client).expect(404);
  });

  it('hesap e-postası tüm üyeliklerle birlikte değişir', async () => {
    const { owner, a, b, userId, customerId } = await linked();
    const ticket = await seed.ticket(b.id, null);
    await seed.sql(
      'UPDATE tickets SET customer_id=$2, requester_email=$3 WHERE id=$1',
      [ticket.id, customerId, owner.email],
    );
    const next = address();

    const wrong = await requestChange(owner.auth, next, 'yanlis-parola').expect(
      403,
    );
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    await requestChange(owner.auth, next).expect(202);
    const token = (await changeToken(next))!;
    // Doğrulanana kadar hiçbir adres değişmez.
    expect((await row('users', userId)).email).toBe(owner.email);

    const results = await Promise.all([confirm(token), confirm(token)]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
      200, 401,
    ]);
    expect(results.find((r) => r.status === 200)!.body).toEqual({
      detachedCompanies: [],
    });
    expect((await row('users', userId)).email).toBe(next);
    expect((await row('customers', customerId)).email).toBe(next);
    expect(
      await seed.sql('SELECT requester_email FROM tickets WHERE id=$1', [
        ticket.id,
      ]),
    ).toEqual([{ requester_email: next }]);
    await get('/auth/memberships', owner.auth).expect(401);
    await post('/auth/account/sessions')
      .send({ email: owner.email, password: PASSWORD })
      .expect(401);
    const session = await post('/auth/account/sessions')
      .send({ email: next, password: PASSWORD })
      .expect(201);
    const list = await get(
      '/auth/memberships',
      bearer(session.body.accessToken as string),
    ).expect(200);
    expect(
      list.body.memberships.map((m: Membership) => m.companyId).sort(),
    ).toEqual([a.id, b.id].sort());
  });

  it('bir şirketteki çakışma tüm değişikliği reddeder', async () => {
    const { owner, b, userId, customerId } = await linked();
    const next = address();
    const other = await customer(b.id, next);
    await requestChange(owner.auth, next).expect(202);
    const token = (await changeToken(next))!;

    const res = await confirm(token).expect(409);
    expect(res.body.code).toBe('EMAIL_CHANGE_CONFLICT');
    expect(res.body.message).toContain(b.name);
    expect((await row('users', userId)).email).toBe(owner.email);
    expect((await row('customers', customerId)).email).toBe(owner.email);
    await get('/auth/memberships', owner.auth).expect(200);

    // Çakışma giderilince aynı bağlantı kullanılabilir.
    await seed.sql('DELETE FROM customers WHERE id=$1', [other]);
    await confirm(token).expect(200);
  });

  it('başka hesabın adresine geçilemez; eski bağlantı yeni istekle düşer', async () => {
    const owner = await account();
    const other = await account();
    await requestChange(owner.auth, other.email).expect(202);
    const taken = (await changeToken(other.email))!;
    await confirm(taken).expect(409);

    const next = address();
    await requestChange(owner.auth, next).expect(202);
    await confirm(taken).expect(401);
    await confirm((await changeToken(next))!).expect(200);
  });

  it('engelli üyelik ayrılır; kayıt ve engel aynen kalır', async () => {
    const { owner, b, userId, customerId, client } = await linked();
    await post(`/customers/${customerId}/block`, b.auth).expect(200);
    const next = address();
    await requestChange(owner.auth, next).expect(202);

    const res = await confirm((await changeToken(next))!).expect(200);
    expect(res.body).toEqual({ detachedCompanies: [b.name] });
    expect((await row('users', userId)).email).toBe(next);
    expect(await row('customers', customerId)).toMatchObject({
      email: owner.email,
      account_id: null,
    });
    expect(
      await seed.sql('SELECT email FROM blocked_emails WHERE company_id=$1', [
        b.id,
      ]),
    ).toEqual([{ email: owner.email }]);
    const session = await post('/auth/account/sessions')
      .send({ email: next, password: PASSWORD })
      .expect(201);
    await contextFor(bearer(session.body.accessToken as string), client).expect(
      404,
    );
  });
  it('bildirimdeki ticket yalnızca kendi şirketinin bağlamıyla açılır', async () => {
    const { owner, a, b, staff } = await linked();
    const [own, foreign] = [
      await seed.ticket(a.id, null),
      await seed.ticket(b.id, null),
    ];
    const asStaff = await enter(owner.auth, staff);
    await get(`/tickets/${own.id}`, asStaff).expect(200);
    await get(`/tickets/${foreign.id}`, asStaff).expect(404);
  });
});
