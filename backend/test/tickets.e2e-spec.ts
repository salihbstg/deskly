import request from 'supertest';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit.js';
import { VerificationPurpose } from '../src/email/enums/verification-purpose.enum.js';
import {
  MAIL_TRANSPORT,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { TokenService } from '../src/email/services/token.service.js';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Auth = Record<string, string>;

describe('Ticket oluşturma (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let transport: TestTransport;
  let worker: OutboxWorker;
  let sequence = 0;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
    transport = context.app.get(MAIL_TRANSPORT, { strict: false });
    worker = context.app.get(OutboxWorker, { strict: false });
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    context.app.get(RateLimitService, { strict: false })['windows'].clear();
    transport.sent.length = 0;
    await seed.sql('DELETE FROM email_notifications');
  });

  const http = () => request(context.app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const company = async (mode = 'OPEN') => {
    const a = await seed.company();
    await seed.sql('UPDATE companies SET customer_access_mode=$2 WHERE id=$1', [
      a.id,
      mode,
    ]);
    const [category] = await seed.sql(
      `INSERT INTO categories(company_id,name) VALUES ($1,'Genel') RETURNING id`,
      [a.id],
    );
    return { ...a, categoryId: category.id as string };
  };
  type Company = Awaited<ReturnType<typeof company>>;

  const customer = async (
    a: Company,
    { email = `c${++sequence}@x.com`, approved = true } = {},
  ) => {
    const [{ id }] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name,email_verified_at,approved_at,approved_by_id)
       VALUES ($1,$2,'C',now(),CASE WHEN $3::boolean THEN now() END,CASE WHEN $3::boolean THEN $4::uuid END)
       RETURNING id`,
      [a.id, email, approved, a.founderId],
    );
    return {
      id: id as string,
      email,
      auth: await seed.bearer(id, a.id, 'customer'),
    };
  };
  const guestToken = async (a: Company, email: string) =>
    (
      await context.app
        .get(TokenService, { strict: false })
        .issue(context.app.get(DataSource).manager, {
          companyId: a.id,
          email,
          purpose: VerificationPurpose.TICKET_CREATION,
          ticketId: null,
        })
    ).raw;
  const body = (a: Company, extra: object = {}) => ({
    categoryId: a.categoryId,
    subject: 'Konu',
    message: 'Mesaj',
    ...extra,
  });
  const open = (a: Company, auth: Auth = {}, extra: object = {}) =>
    http().post('/tickets').set(auth).send(body(a, extra));
  const asGuest = (a: Company, verificationToken: string) =>
    open(a, {}, { verificationToken });

  const tables = [
    'tickets',
    'ticket_messages',
    'ticket_status_history',
    'ticket_assignment_history',
    'email_notifications',
  ];
  const counts = async (companyId: string) => {
    const result: number[] = [];
    for (const table of tables) {
      const [row] = await seed.sql(
        `SELECT count(*)::int n FROM ${table} WHERE company_id=$1`,
        [companyId],
      );
      result.push(row.n);
    }
    return result;
  };
  const NOTHING = [0, 0, 0, 0, 0];
  const assignees = async (companyId: string) =>
    (
      await seed.sql(
        `SELECT new_assignee_id id FROM ticket_assignment_history
         WHERE company_id=$1 ORDER BY created_at`,
        [companyId],
      )
    ).map((r: { id: string }) => r.id);
  const consumed = async (companyId: string) =>
    (
      await seed.sql(
        `SELECT count(*)::int n FROM email_verifications
         WHERE company_id=$1 AND consumed_at IS NOT NULL`,
        [companyId],
      )
    )[0].n;

  it('Customer ticketı tüm kayıtlarla açar; istemci kimlik alanları yok sayılır', async () => {
    const a = await company('RESTRICTED');
    const other = await company();
    const employee = await seed.user(a.id, 'EMPLOYEE', 'emp@x.com');
    const c = await customer(a);
    const res = await open(a, c.auth, {
      companyId: other.id,
      customerId: other.founderId,
      assigneeId: a.founderId,
      status: 'CLOSED',
      subject: '  Fatura  ',
    }).expect(201);
    expect(res.body).toMatchObject({
      subject: 'Fatura',
      status: 'OPEN',
      categoryId: a.categoryId,
    });
    expect(res.body).not.toHaveProperty('assigneeId');

    const [ticket] = await seed.sql('SELECT * FROM tickets WHERE id=$1', [
      res.body.id,
    ]);
    expect(ticket).toMatchObject({
      company_id: a.id,
      customer_id: c.id,
      requester_email: c.email,
      assignee_id: employee,
    });
    expect(await counts(a.id)).toEqual([1, 1, 1, 1, 2]);
    expect(
      await seed.sql(
        `SELECT method, reason, previous_assignee_id p FROM ticket_assignment_history
         WHERE company_id=$1`,
        [a.id],
      ),
    ).toEqual([{ method: 'AUTO', reason: 'NEW_TICKET', p: null }]);
    expect(
      await seed.sql(
        `SELECT type, recipient_email r, ticket_id t FROM email_notifications
         WHERE company_id=$1 ORDER BY type::text`,
        [a.id],
      ),
    ).toEqual([
      { type: 'TICKET_ASSIGNED', r: 'emp@x.com', t: res.body.id },
      { type: 'TICKET_CREATED', r: c.email, t: res.body.id },
    ]);
    await worker.processDue();
    expect(transport.sent).toHaveLength(2);
    // Customer için guest token üretilmez.
    expect(
      await seed.sql('SELECT 1 FROM email_verifications WHERE company_id=$1', [
        a.id,
      ]),
    ).toEqual([]);
    await http()
      .get(`/my/tickets/${res.body.id}`)
      .set(c.auth)
      .expect(200, res.body);
    expect(await counts(other.id)).toEqual(NOTHING);
  });

  it('Guest uçtan uca: doğrulama, ticket, erişim bağlantısı, okuma', async () => {
    const a = await company();
    await http()
      .post('/auth/ticket-verification-requests')
      .send({ companyId: a.id, email: ' Misafir@X.com ' })
      .expect(202);
    await vi.waitFor(async () => expect((await counts(a.id))[4]).toBe(1));
    await worker.processDue();
    const token = () => transport.sent.at(-1)!.text.match(/token=([\w-]+)/)![1];
    const res = await asGuest(a, token()).expect(201);
    const [ticket] = await seed.sql('SELECT * FROM tickets WHERE id=$1', [
      res.body.id,
    ]);
    expect(ticket).toMatchObject({
      customer_id: null,
      requester_email: 'misafir@x.com',
      assignee_id: null,
    });
    await asGuest(a, token()).expect(401);

    await worker.processDue();
    const link = token();
    const [stored] = await seed.sql(
      `SELECT token_hash, ticket_id, extract(epoch from expires_at-created_at)::int ttl
       FROM email_verifications WHERE company_id=$1 AND purpose='TICKET_ACCESS'`,
      [a.id],
    );
    expect(stored.token_hash).not.toContain(link);
    expect(stored.ticket_id).toBe(res.body.id);
    expect(Math.abs(stored.ttl - 7 * 86400)).toBeLessThan(5);
    const session = await http()
      .post('/auth/ticket-access-sessions')
      .send({ token: link })
      .expect(201);
    const jwt = bearer(session.body.accessToken);
    await http().get(`/my/tickets/${res.body.id}`).set(jwt).expect(200);
    // Guest oturumu yeni ticket açamaz.
    await open(a, jwt).expect(403);
  });

  it('doğrulama bağlantısı companyId taşır; yabancı kategori tokenı tüketmez', async () => {
    const a = await company();
    const other = await company();
    await http()
      .post('/auth/ticket-verification-requests')
      .send({ companyId: a.id, email: 'm@x.com' })
      .expect(202);
    await vi.waitFor(async () => expect((await counts(a.id))[4]).toBe(1));
    await worker.processDue();
    const [, fragment] = /\/tickets\/new#(\S+)/.exec(
      transport.sent.at(-1)!.text,
    )!;
    const params = new URLSearchParams(fragment);
    expect(params.get('companyId')).toBe(a.id);
    const verificationToken = params.get('token')!;

    // Fragment'teki companyId yetki vermez: şirket yalnızca token'dan gelir.
    await open(
      a,
      {},
      { verificationToken, categoryId: other.categoryId, companyId: other.id },
    ).expect(404);
    expect(await consumed(a.id)).toBe(0);
    expect((await counts(other.id))[0]).toBe(0);
    await asGuest(a, verificationToken).expect(201);
  });

  it('OPEN modda mevcut Customer adresi ticketa bağlanır', async () => {
    const a = await company();
    const c = await customer(a, { approved: false });
    await seed.sql('UPDATE customers SET email_verified_at=NULL WHERE id=$1', [
      c.id,
    ]);
    const res = await asGuest(a, await guestToken(a, c.email)).expect(201);
    const [row] = await seed.sql(
      `SELECT t.customer_id, c.email_verified_at v FROM tickets t
       JOIN customers c ON c.id=t.customer_id WHERE t.id=$1`,
      [res.body.id],
    );
    expect(row.customer_id).toBe(c.id);
    expect(row.v).not.toBeNull();
  });

  it('RESTRICTED: onaysız, doğrulanmamış, pasif müşteri ve misafir açamaz', async () => {
    const a = await company('RESTRICTED');
    const unapproved = await customer(a, { approved: false });
    const unverified = await customer(a);
    const passive = await customer(a);
    await seed.sql('UPDATE customers SET email_verified_at=NULL WHERE id=$1', [
      unverified.id,
    ]);
    await seed.sql('UPDATE customers SET is_active=false WHERE id=$1', [
      passive.id,
    ]);
    await open(a, unapproved.auth).expect(403);
    await open(a, unverified.auth).expect(403);
    await open(a, passive.auth).expect(401);
    await asGuest(a, await guestToken(a, 'g@x.com')).expect(403);
    expect(await counts(a.id)).toEqual(NOTHING);
    expect(await consumed(a.id)).toBe(0);
  });

  it('RESTRICTED şirkete doğrulama bağlantısı yazılmaz', async () => {
    const a = await company('RESTRICTED');
    await http()
      .post('/auth/ticket-verification-requests')
      .send({ companyId: a.id, email: 'g@x.com' })
      .expect(202);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await counts(a.id)).toEqual(NOTHING);
  });

  it('SITE_ACCOUNT reddedilir', async () => {
    const a = await company('SITE_ACCOUNT');
    const c = await customer(a);
    await open(a, c.auth).expect(403);
    await asGuest(a, await guestToken(a, 'g@x.com')).expect(403);
    expect(await counts(a.id)).toEqual(NOTHING);
    expect(await consumed(a.id)).toBe(0);
  });

  it('pasif ve başka şirketin kategorisi reddedilir; token harcanmaz', async () => {
    const a = await company();
    const b = await company();
    const token = await guestToken(a, 'g@x.com');
    await open(
      a,
      {},
      {
        verificationToken: token,
        categoryId: b.categoryId,
      },
    ).expect(404);
    await seed.sql('UPDATE categories SET is_active=false WHERE id=$1', [
      a.categoryId,
    ]);
    await asGuest(a, token).expect(409);
    expect(await counts(a.id)).toEqual(NOTHING);
    expect(await consumed(a.id)).toBe(0);
    await seed.sql('UPDATE categories SET is_active=true WHERE id=$1', [
      a.categoryId,
    ]);
    await asGuest(a, token).expect(201);
  });

  it('engellenmiş Customer ve Guest açamaz', async () => {
    const a = await company();
    const c = await customer(a);
    for (const email of [c.email, 'g@x.com']) {
      await http()
        .post('/blocked-emails')
        .set(a.auth)
        .send({ email })
        .expect(201);
    }
    await open(a, c.auth).expect(403);
    await asGuest(a, await guestToken(a, 'g@x.com')).expect(403);
    expect(await counts(a.id)).toEqual(NOTHING);
  });

  it('personel, kimliksiz ve geçersiz istekler reddedilir', async () => {
    const a = await company();
    const employee = await seed.bearer(await seed.user(a.id), a.id);
    await open(a, a.auth).expect(403);
    await open(a, employee).expect(403);
    await open(a).expect(401);
    await open(a, { Authorization: 'Bearer bozuk' }).expect(401);
    await open(a, { Authorization: '' }).expect(401);
    await asGuest(a, 'x'.repeat(43)).expect(401);
    const c = await customer(a);
    await open(a, c.auth, { verificationToken: 'x'.repeat(43) }).expect(400);
    await open(a, c.auth, { subject: ' ', message: '' }).expect(400);
    expect(await counts(a.id)).toEqual(NOTHING);
  });

  it('başka requester ve şirket ticketı okuyamaz', async () => {
    const a = await company();
    const b = await company();
    const c = await customer(a);
    const { body: ticket } = await open(a, c.auth).expect(201);
    const path = `/my/tickets/${ticket.id}`;
    await http()
      .get(path)
      .set((await customer(a)).auth)
      .expect(404);
    await http()
      .get(path)
      .set((await customer(b, { email: c.email })).auth)
      .expect(404);
    await http().get(path).set(a.auth).expect(403);
    await http().get(path).expect(401);
  });

  it('CLOSED olmayan ticket varken 409; kapanınca yenisi açılır', async () => {
    const a = await company();
    const employee = await seed.user(a.id);
    const c = await customer(a);
    const first = await open(a, c.auth).expect(201);
    await open(a, c.auth).expect(409);
    const token = await guestToken(a, c.email);
    await asGuest(a, token).expect(409);
    expect(await consumed(a.id)).toBe(0);

    await context.db.transaction(async (m) => {
      await m.query(
        `UPDATE tickets SET status='CLOSED', closed_at=now() WHERE id=$1`,
        [first.body.id],
      );
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,'OPEN','CLOSED','USER',$3)`,
        [a.id, first.body.id, employee],
      );
    });
    await asGuest(a, token).expect(201);
  });

  it('aynı requester eşzamanlı iki ticket açamaz', async () => {
    const a = await company();
    const c = await customer(a);
    const statuses = await queued(context, a.id, [
      () => open(a, c.auth),
      () => open(a, c.auth),
    ]);
    expect(statuses).toEqual([201, 409]);
    expect((await counts(a.id))[0]).toBe(1);
  });

  it('Round Robin: pasif ve Founder atlanır, NULL önce, sırayla döner', async () => {
    const a = await company();
    const [first, second, passive] = [
      await seed.user(a.id),
      await seed.user(a.id),
      await seed.user(a.id),
    ];
    await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [passive]);
    await seed.sql(
      `UPDATE users SET last_assigned_at=now() - interval '1 day' WHERE id=$1`,
      [first],
    );
    for (let i = 0; i < 4; i++) {
      await open(a, (await customer(a)).auth).expect(201);
    }
    expect(await assignees(a.id)).toEqual([second, first, second, first]);
    const rows = await seed.sql(
      'SELECT id FROM users WHERE company_id=$1 AND last_assigned_at IS NOT NULL',
      [a.id],
    );
    expect(rows.map((r: { id: string }) => r.id).sort()).toEqual(
      [first, second].sort(),
    );
  });

  it('eşzamanlı oluşturmada atama sırası bozulmaz', async () => {
    const a = await company();
    await seed.user(a.id);
    await seed.user(a.id);
    const customers = [];
    for (let i = 0; i < 4; i++) customers.push(await customer(a));
    const statuses = await queued(
      context,
      a.id,
      customers.map((c) => () => open(a, c.auth)),
    );
    expect(statuses).toEqual([201, 201, 201, 201]);
    const order = await assignees(a.id);
    expect(order[0]).not.toBe(order[1]);
    expect(order.slice(2)).toEqual(order.slice(0, 2));
  });

  it('aktif Employee yoksa atanmadan kalır ve atama kaydı oluşmaz', async () => {
    const a = await company();
    const c = await customer(a);
    const { body: ticket } = await open(a, c.auth).expect(201);
    const [row] = await seed.sql(
      'SELECT assignee_id FROM tickets WHERE id=$1',
      [ticket.id],
    );
    expect(row.assignee_id).toBeNull();
    expect(await counts(a.id)).toEqual([1, 1, 1, 0, 1]);
  });

  it.each([
    'ticket_messages',
    'ticket_assignment_history',
    'email_notifications',
  ])('%s yazılamazsa her şey ve token tüketimi geri alınır', async (table) => {
    const a = await company();
    const employee = await seed.user(a.id);
    const token = await guestToken(a, 'g@x.com');
    await seed.sql(`CREATE FUNCTION test_fail() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END $$`);
    await seed.sql(`CREATE TRIGGER test_fail BEFORE INSERT ON ${table}
        FOR EACH ROW EXECUTE FUNCTION test_fail()`);
    try {
      await asGuest(a, token).expect(500);
    } finally {
      await seed.sql(`DROP TRIGGER test_fail ON ${table}`);
      await seed.sql('DROP FUNCTION test_fail()');
    }
    expect(await counts(a.id)).toEqual(NOTHING);
    expect(await consumed(a.id)).toBe(0);
    const [user] = await seed.sql(
      'SELECT last_assigned_at FROM users WHERE id=$1',
      [employee],
    );
    expect(user.last_assigned_at).toBeNull();
    await asGuest(a, token).expect(201);
  });

  it.each([
    ['engelleme', 403],
    ['kategori pasifleştirme', 409],
    ['şirket pasifleştirme', 409],
  ])('bekleyen istek sırasında %s uygulanır', async (change, status) => {
    const a = await company();
    const c = await customer(a);
    const statuses = await queued(context, a.id, [
      () =>
        change === 'engelleme'
          ? http().post('/blocked-emails').set(a.auth).send({ email: c.email })
          : change === 'kategori pasifleştirme'
            ? http().delete(`/categories/${a.categoryId}`).set(a.auth)
            : http().delete(`/companies/${a.id}`).set(a.auth),
      () => open(a, c.auth),
    ]);
    expect(statuses[1]).toBe(status);
    expect((await counts(a.id))[0]).toBe(0);
  });
});
