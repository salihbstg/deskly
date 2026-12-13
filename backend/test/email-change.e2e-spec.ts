import request from 'supertest';
import {
  MAIL_TRANSPORT,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { TokenService } from '../src/email/services/token.service.js';
import { TicketAccessService } from '../src/security/services/ticket-access.service.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Müşteri e-posta değişikliği (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let transport: TestTransport;
  let sequence = 0;

  beforeAll(async () => {
    context = await createTestApp([], { TRUST_PROXY: '1' });
    seed = seeder(context);
    transport = context.app.get(MAIL_TRANSPORT, { strict: false });
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  const http = () => request(context.app.getHttpServer());
  // Her istek ayrı IP'den gelir; IP başına sınır testleri etkilemesin.
  const post = (path: string, body: object) =>
    http()
      .post(path)
      .set('X-Forwarded-For', `10.0.${++sequence % 250}.${sequence % 200}`)
      .send(body);

  /** Kuyruğu boşaltır; `to` adresine giden postaları döndürür. */
  const deliver = async () => {
    const worker = context.app.get(OutboxWorker, { strict: false });
    const before = transport.sent.length;
    await worker.processDue();
    await worker.processDue();
    return transport.sent.slice(before);
  };
  const tokenFor = async (to: string) => {
    const mail = (await deliver()).find((m) => m.to === to);
    return /token=([\w-]+)/.exec(mail!.text)![1];
  };
  const clear = () => seed.sql('DELETE FROM email_notifications');

  const customer = async (
    auth: { Authorization: string },
    email: string,
  ): Promise<string> =>
    (
      await http()
        .post('/customers')
        .set(auth)
        .send({ email, fullName: 'C' })
        .expect(201)
    ).body.id;
  const verify = (id: string) =>
    seed.sql('UPDATE customers SET email_verified_at=now() WHERE id=$1', [id]);
  const change = (auth: { Authorization: string }, id: string, email: string) =>
    http().patch(`/customers/${id}`).set(auth).send({ email });
  const confirm = (token: string) =>
    post('/auth/email-change-confirmations', { token });
  const row = async (table: 'customers' | 'tickets', id: string) =>
    (await seed.sql(`SELECT * FROM ${table} WHERE id=$1`, [id]))[0];
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  const login = async (companyId: string, email: string) => {
    await seed.sql(
      `INSERT INTO email_notifications(company_id,type,recipient_email)
       VALUES ($1,'CUSTOMER_LOGIN',$2)`,
      [companyId, email],
    );
    const res = await post('/auth/customer/sessions', {
      token: await tokenFor(email),
    }).expect(201);
    return bearer(res.body.accessToken);
  };
  const guestToken = async (companyId: string, email: string) => {
    await context.app
      .get(TicketAccessService, { strict: false })
      .enqueueLink(companyId, email);
    return tokenFor(email);
  };
  const guestSession = async (companyId: string, email: string) => {
    const res = await post('/auth/ticket-access-sessions', {
      token: await guestToken(companyId, email),
    }).expect(201);
    return bearer(res.body.accessToken);
  };

  /** Doğrulanmış müşteri ve aynı adresli açık misafir ticket'ı. */
  const scenario = async (email: string) => {
    const company = await seed.company();
    const employee = await seed.user(company.id);
    const staff = await seed.bearer(employee, company.id);
    const ticket = await seed.ticket(company.id, employee);
    await seed.sql('UPDATE tickets SET requester_email=$2 WHERE id=$1', [
      ticket.id,
      email,
    ]);
    const id = await customer(company.auth, email);
    await verify(id);
    await clear();
    return { company, staff, ticket, id };
  };

  it('doğrulanana kadar değişmez; onay sonrası erişim yeni adrese geçer', async () => {
    const { company, staff, ticket, id } = await scenario('eski@x.com');
    const oldCustomer = await login(company.id, 'eski@x.com');
    const oldGuest = await guestSession(company.id, 'eski@x.com');
    const oldLink = await guestToken(company.id, 'eski@x.com');

    const res = await change(company.auth, id, 'yeni@x.com').expect(200);
    expect(res.body).toMatchObject({
      email: 'eski@x.com',
      pendingEmail: 'yeni@x.com',
    });
    expect((await row('tickets', ticket.id)).requester_email).toBe(
      'eski@x.com',
    );
    await http().get('/me').set(oldCustomer).expect(200);
    await http().get('/me').set(oldGuest).expect(200);
    const token = await tokenFor('yeni@x.com');

    // Eski adrese bekleyen bildirim onayda yeni adrese yeniden yazılır.
    await http()
      .post(`/tickets/${ticket.id}/messages`)
      .set(staff)
      .send({ content: 'yanıt' })
      .expect(201);
    await confirm(token).expect(204);

    expect(await row('customers', id)).toMatchObject({
      email: 'yeni@x.com',
      pending_email: null,
      session_version: 1,
    });
    expect(await row('tickets', ticket.id)).toMatchObject({
      requester_email: 'yeni@x.com',
      customer_id: id,
      access_version: 1,
    });
    await http().get('/me').set(oldCustomer).expect(401);
    await http().get('/me').set(oldGuest).expect(401);
    await http().get(`/my/tickets/${ticket.id}`).set(oldGuest).expect(401);
    await post('/auth/ticket-access-sessions', { token: oldLink }).expect(401);
    await http().get('/me').set(staff).expect(200);
    await confirm(token).expect(401);

    const sent = await deliver();
    expect(sent.map((m) => m.to)).toEqual(['yeni@x.com']);
    expect(sent[0].subject).toBe('Deskly: yeni mesaj');

    await context.app
      .get(TicketAccessService, { strict: false })
      .enqueueLink(company.id, 'eski@x.com');
    expect((await deliver()).map((m) => m.to)).toEqual([]);

    const newCustomer = await login(company.id, 'yeni@x.com');
    await http().get(`/my/tickets/${ticket.id}`).set(newCustomer).expect(200);
    const newGuest = await guestSession(company.id, 'yeni@x.com');
    await http().get(`/my/tickets/${ticket.id}`).set(newGuest).expect(200);
  });

  it('doğrulanmamış eski adresle açılmış misafir ticket’ı sahiplenilemez', async () => {
    const { company, ticket, id } = await scenario('dogrulanmamis@x.com');
    await seed.sql('UPDATE customers SET email_verified_at=NULL WHERE id=$1', [
      id,
    ]);
    await change(company.auth, id, 'd2@x.com').expect(409);
    expect((await row('customers', id)).pending_email).toBeNull();

    // İstekten sonra doğrulama düşerse onay da reddedilir.
    await verify(id);
    await change(company.auth, id, 'd2@x.com').expect(200);
    const token = await tokenFor('d2@x.com');
    await seed.sql('UPDATE customers SET email_verified_at=NULL WHERE id=$1', [
      id,
    ]);
    await confirm(token).expect(409);
    expect((await row('tickets', ticket.id)).customer_id).toBeNull();
    expect((await row('customers', id)).email).toBe('dogrulanmamis@x.com');
  });

  it('çakışma, engel ve pasiflik istekte ve onayda reddedilir', async () => {
    const { company, ticket, id } = await scenario('k@x.com');
    await customer(company.auth, 'dolu@x.com');
    await change(company.auth, id, 'dolu@x.com').expect(409);

    // Başka bir açık talebin adresi.
    const other = await seed.ticket(company.id, null);
    await change(company.auth, id, other.email).expect(409);

    await change(company.auth, id, 'k2@x.com').expect(200);
    const second = await customer(company.auth, 'baska@x.com');
    await change(company.auth, second, 'k2@x.com').expect(409);
    const token = await tokenFor('k2@x.com');

    const failures: Array<[string, string, number]> = [
      [
        `INSERT INTO customers(company_id,email,full_name) VALUES ('${company.id}','k2@x.com','X')`,
        `DELETE FROM customers WHERE email='k2@x.com'`,
        409,
      ],
      [
        `INSERT INTO blocked_emails(company_id,email,blocked_by_id) VALUES ('${company.id}','k2@x.com','${company.founderId}')`,
        `DELETE FROM blocked_emails WHERE email='k2@x.com'`,
        409,
      ],
      [
        `UPDATE customers SET is_active=false WHERE id='${id}'`,
        `UPDATE customers SET is_active=true WHERE id='${id}'`,
        401,
      ],
      [
        `UPDATE companies SET is_active=false WHERE id='${company.id}'`,
        `UPDATE companies SET is_active=true WHERE id='${company.id}'`,
        401,
      ],
    ];
    for (const [apply, undo, status] of failures) {
      await seed.sql(apply);
      await confirm(token).expect(status);
      expect((await row('tickets', ticket.id)).requester_email).toBe('k@x.com');
      await seed.sql(undo);
    }
    await confirm(token).expect(204);
  });

  it('iptal veya değiştirilen isteğin bağlantısı ve e-postası geçersizdir', async () => {
    const { company, id } = await scenario('i@x.com');
    await change(company.auth, id, 'i2@x.com').expect(200);
    const first = await tokenFor('i2@x.com');
    await change(company.auth, id, 'i3@x.com').expect(200);
    await confirm(first).expect(401);

    await change(company.auth, id, 'i@x.com').expect(200);
    expect((await row('customers', id)).pending_email).toBeNull();
    expect((await deliver()).map((m) => m.to)).toEqual([]);
    expect((await row('customers', id)).email).toBe('i@x.com');
  });

  const worker = () => context.app.get(OutboxWorker, { strict: false });
  const tokenIn = (text: string) => /token=([\w-]+)/.exec(text)![1];

  it('aynı adrese yeni istek eski bağlantıyı yeni e-postadan önce düşürür', async () => {
    const { company, id } = await scenario('t@x.com');
    await change(company.auth, id, 't2@x.com').expect(200);
    const first = await tokenFor('t2@x.com');
    // İkinci istekten sonra, gönderilmemiş bir öncekinin iptali de sınanır.
    await change(company.auth, id, 't2@x.com').expect(200);
    await change(company.auth, id, 't2@x.com').expect(200);
    await confirm(first).expect(401);
    const rows = await seed.sql(
      `SELECT status FROM email_notifications WHERE company_id=$1
       AND type='EMAIL_CHANGE' ORDER BY created_at`,
      [company.id],
    );
    expect(rows.map((r: { status: string }) => r.status)).toEqual([
      'SENT',
      'FAILED',
      'PENDING',
    ]);

    const sent = await deliver();
    expect(sent.map((m) => m.to)).toEqual(['t2@x.com']);
    await confirm(tokenIn(sent[0].text)).expect(204);
  });

  it('kontrolü geçmiş eski worker, yeni istekten sonra token üretemez', async () => {
    const { company, id } = await scenario('w@x.com');
    await change(company.auth, id, 'w2@x.com').expect(200);
    const target = worker() as unknown as {
      cancellation: (...args: unknown[]) => Promise<string | null>;
      processDue: () => Promise<void>;
    };
    const original = target.cancellation.bind(target);
    const spy = vi
      .spyOn(target, 'cancellation')
      .mockImplementationOnce(async (...args) => {
        const result = await original(...args);
        await change(company.auth, id, 'w2@x.com').expect(200);
        return result;
      });
    const before = transport.sent.length;
    await target.processDue();
    spy.mockRestore();

    expect(transport.sent.length).toBe(before);
    const tokens = () =>
      seed.sql('SELECT 1 FROM email_verifications WHERE company_id=$1', [
        company.id,
      ]);
    expect(await tokens()).toEqual([]);
    await confirm(await tokenFor('w2@x.com')).expect(204);
  });

  it('token üretilirken gelen istek bekler ve o token’ı düşürür', async () => {
    const { company, id } = await scenario('l@x.com');
    await change(company.auth, id, 'l2@x.com').expect(200);
    const tokens = context.app.get(TokenService, { strict: false });
    const issue = tokens.issue.bind(tokens);
    let resend: Promise<unknown> | undefined;
    let finished = false;
    const spy = vi
      .spyOn(tokens, 'issue')
      .mockImplementationOnce(async (manager, scope) => {
        const token = await issue(manager, scope);
        resend = change(company.auth, id, 'l2@x.com')
          .expect(200)
          .then(() => (finished = true));
        await new Promise((resolve) => setTimeout(resolve, 500));
        // Satır kilidi bizdeyken yeni istek tamamlanamaz.
        expect(finished).toBe(false);
        return token;
      });
    const before = transport.sent.length;
    await worker().processDue();
    spy.mockRestore();
    await resend;
    expect(finished).toBe(true);

    // Eski e-posta yola çıkmış olabilir; bağlantısı artık çalışmaz.
    for (const mail of transport.sent.slice(before)) {
      await confirm(tokenIn(mail.text)).expect(401);
    }
    const [{ alive }] = await seed.sql(
      `SELECT count(*)::int AS alive FROM email_verifications
       WHERE company_id=$1 AND expires_at > now() AND consumed_at IS NULL`,
      [company.id],
    );
    expect(alive).toBe(0);
    await confirm(await tokenFor('l2@x.com')).expect(204);
  });

  it('CLOSED ticket geçmişi ve başka şirket etkilenmez', async () => {
    const other = await scenario('ortak@x.com');
    const { company, staff, ticket, id } = await scenario('ortak@x.com');
    await http()
      .patch(`/tickets/${ticket.id}/status`)
      .set(staff)
      .send({ status: 'CLOSED' })
      .expect(200);
    await clear();
    const before = await row('tickets', ticket.id);
    const otherBefore = [
      await row('customers', other.id),
      await row('tickets', other.ticket.id),
    ];

    await change(company.auth, id, 'taze@x.com').expect(200);
    await confirm(await tokenFor('taze@x.com')).expect(204);

    expect(await row('tickets', ticket.id)).toEqual({
      ...before,
      access_version: 1,
    });
    expect([
      await row('customers', other.id),
      await row('tickets', other.ticket.id),
    ]).toEqual(otherBefore);
  });

  it('transaction başarısız olursa hiçbir değişiklik ve token tüketimi kalmaz', async () => {
    const { company, staff, ticket, id } = await scenario('r@x.com');
    await change(company.auth, id, 'r2@x.com').expect(200);
    const token = await tokenFor('r2@x.com');
    await http()
      .post(`/tickets/${ticket.id}/messages`)
      .set(staff)
      .send({ content: 'yanıt' })
      .expect(201);
    const snapshot = async () => [
      await row('customers', id),
      await row('tickets', ticket.id),
      await seed.sql(
        'SELECT * FROM email_notifications WHERE company_id=$1 ORDER BY id',
        [company.id],
      ),
      await seed.sql(
        'SELECT * FROM email_verifications WHERE company_id=$1 ORDER BY id',
        [company.id],
      ),
    ];
    const before = await snapshot();
    // Son adım olan yeni bildirim yazımı patlar.
    await seed.sql(`CREATE FUNCTION test_fail() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'test'; END $$`);
    await seed.sql(`CREATE TRIGGER test_fail BEFORE INSERT ON email_notifications
      FOR EACH ROW EXECUTE FUNCTION test_fail()`);
    try {
      await confirm(token).expect(500);
      expect(await snapshot()).toEqual(before);
    } finally {
      await seed.sql('DROP TRIGGER test_fail ON email_notifications');
      await seed.sql('DROP FUNCTION test_fail()');
    }
    await confirm(token).expect(204);
  });
});
