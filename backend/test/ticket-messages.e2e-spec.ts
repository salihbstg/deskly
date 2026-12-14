import request from 'supertest';
import {
  MAIL_TRANSPORT,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Auth = Record<string, string>;

describe('Ticket mesajları (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  const http = () => request(context.app.getHttpServer());

  /** Atanmış bir ticket; müşteri hesabı ve misafir oturumu ile. */
  const setup = async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id, 'EMPLOYEE', 'emp@x.com');
    const t = await seed.ticket(a.id, employee);
    const [{ id: customerId }] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name,email_verified_at)
       VALUES ($1,$2,'C',now()) RETURNING id`,
      [a.id, t.email],
    );
    await seed.sql('UPDATE tickets SET customer_id=$2 WHERE id=$1', [
      t.id,
      customerId,
    ]);
    return {
      a,
      t,
      employee,
      customerId: customerId as string,
      staff: await seed.bearer(employee, a.id),
      customer: await seed.bearer(customerId, a.id, 'customer'),
      guest: await seed.sign({
        sub: t.id,
        ticketId: t.id,
        companyId: a.id,
        type: 'guest',
      }),
    };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;

  const staffPost = (s: Setup, auth: Auth = s.staff, content = 'yanıt') =>
    http().post(`/tickets/${s.t.id}/messages`).set(auth).send({ content });
  const myPost = (s: Setup, auth: Auth = s.customer, content = 'soru') =>
    http().post(`/my/tickets/${s.t.id}/messages`).set(auth).send({ content });

  const move = (s: Setup, to: 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED') =>
    context.db.transaction(async (m) => {
      const columns = {
        IN_PROGRESS: '',
        RESOLVED: `, resolved_at=now(), auto_close_at=now() + interval '1 day'`,
        CLOSED: ', closed_at=now()',
      }[to];
      await m.query(`UPDATE tickets SET status=$2${columns} WHERE id=$1`, [
        s.t.id,
        to,
      ]);
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,'OPEN',$3,'USER',$4)`,
        [s.a.id, s.t.id, to, s.employee],
      );
    });
  const state = async (s: Setup) => ({
    ticket: (
      await seed.sql(
        'SELECT status, resolved_at, auto_close_at FROM tickets WHERE id=$1',
        [s.t.id],
      )
    )[0],
    messages: (
      await seed.sql('SELECT 1 FROM ticket_messages WHERE ticket_id=$1', [
        s.t.id,
      ])
    ).length,
    history: (
      await seed.sql('SELECT 1 FROM ticket_status_history WHERE ticket_id=$1', [
        s.t.id,
      ])
    ).length,
    mail: await seed.sql(
      `SELECT type, recipient_email r FROM email_notifications
       WHERE ticket_id=$1 ORDER BY created_at`,
      [s.t.id],
    ),
  });

  it('gönderen oturumdan belirlenir; gövdedeki alanlar yok sayılır', async () => {
    const s = await setup();
    const other = await setup();
    const injected = {
      senderType: 'CUSTOMER',
      senderId: other.employee,
      senderUserId: other.employee,
      companyId: other.a.id,
      ticketId: other.t.id,
    };
    const res = await staffPost(s)
      .send({ ...injected, content: '  yanıt  ' })
      .expect(201);
    expect(res.body).toMatchObject({
      senderType: 'EMPLOYEE',
      content: 'yanıt',
      sender: { id: s.employee, fullName: 'U' },
      senderEmail: null,
    });
    const [row] = await seed.sql(
      'SELECT company_id, ticket_id, sender_user_id FROM ticket_messages WHERE id=$1',
      [res.body.id],
    );
    expect(row).toEqual({
      company_id: s.a.id,
      ticket_id: s.t.id,
      sender_user_id: s.employee,
    });

    for (const auth of [s.customer, s.guest]) {
      const mine = await myPost(s, auth)
        .send({ ...injected, senderType: 'EMPLOYEE', content: 'soru' })
        .expect(201);
      expect(Object.keys(mine.body).sort()).toEqual([
        'attachments',
        'content',
        'createdAt',
        'id',
        'senderType',
      ]);
      expect(mine.body.senderType).toBe('CUSTOMER');
    }
    const { mail, ticket } = await state(s);
    expect(ticket.status).toBe('OPEN');
    expect(mail).toEqual([
      { type: 'NEW_MESSAGE', r: s.t.email },
      { type: 'NEW_MESSAGE', r: 'emp@x.com' },
      { type: 'NEW_MESSAGE', r: 'emp@x.com' },
    ]);
    expect((await state(other)).messages).toBe(1);

    const transport: TestTransport = context.app.get(MAIL_TRANSPORT, {
      strict: false,
    });
    await context.app.get(OutboxWorker, { strict: false }).processDue();
    const sent = transport.sent.map((m) => m.text).join('\n');
    expect(sent).not.toMatch(/soru|yanıt\b|token=/);
  });

  it('listeler kronolojik ve sayfalı; requester personel kimliği görmez', async () => {
    const s = await setup();
    await staffPost(s).expect(201);
    await myPost(s, s.guest).expect(201);
    const contents = ['x', 'yanıt', 'soru'];

    const staff = await http()
      .get(`/tickets/${s.t.id}/messages`)
      .set(s.staff)
      .expect(200);
    expect(staff.body.data.map((m: { content: string }) => m.content)).toEqual(
      contents,
    );
    for (const auth of [s.customer, s.guest]) {
      const mine = await http()
        .get(`/my/tickets/${s.t.id}/messages`)
        .query({ limit: 2, page: 2 })
        .set(auth)
        .expect(200);
      expect(mine.body.meta).toEqual({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(mine.body.data).toMatchObject([{ content: 'soru' }]);
      expect(JSON.stringify(mine.body)).not.toMatch(/sender(Email|"|UserId)/);
    }
  });

  it('boş, yalnızca boşluk ve 10.000 üstü içerik reddedilir', async () => {
    const s = await setup();
    for (const content of ['', '   \n\t ', 'a'.repeat(10_001)]) {
      await staffPost(s, s.staff, content).expect(400);
      await myPost(s, s.customer, content).expect(400);
    }
    await myPost(s, s.customer, ` ${'a'.repeat(10_000)} `).expect(201);
    expect((await state(s)).messages).toBe(2);
  });

  it.each(['customer', 'guest'] as const)(
    '%s mesajı RESOLVED ticketı OPEN yapar',
    async (who) => {
      const s = await setup();
      await move(s, 'RESOLVED');
      await myPost(s, s[who]).expect(201);
      const { ticket, history } = await state(s);
      expect(ticket).toEqual({
        status: 'OPEN',
        resolved_at: null,
        auto_close_at: null,
      });
      expect(history).toBe(3);
      const [last] = await seed.sql(
        `SELECT previous_status p, new_status n, actor_type a, changed_by_email e
         FROM ticket_status_history WHERE ticket_id=$1
         ORDER BY created_at DESC LIMIT 1`,
        [s.t.id],
      );
      expect(last).toEqual({
        p: 'RESOLVED',
        n: 'OPEN',
        a: 'CUSTOMER',
        e: s.t.email,
      });
    },
  );

  it('Employee mesajı RESOLVED durumunu; her iki taraf IN_PROGRESS durumunu korur', async () => {
    const resolved = await setup();
    await move(resolved, 'RESOLVED');
    await staffPost(resolved).expect(201);
    expect((await state(resolved)).ticket.status).toBe('RESOLVED');
    expect((await state(resolved)).history).toBe(2);

    const progress = await setup();
    await move(progress, 'IN_PROGRESS');
    await staffPost(progress).expect(201);
    await myPost(progress).expect(201);
    expect((await state(progress)).ticket.status).toBe('IN_PROGRESS');
    expect((await state(progress)).history).toBe(2);
  });

  it('CLOSED ticketa kimse yazamaz; misafir dışındakiler okuyabilir', async () => {
    const s = await setup();
    await move(s, 'CLOSED');
    await staffPost(s).expect(409);
    await myPost(s, s.customer).expect(409);
    // Misafirin kapalı ticket'ta oturumu geçersizdir (iş kuralı 8.2).
    const posted = await myPost(s, s.guest).expect(401);
    expect(posted.body.code).toBe('TICKET_CLOSED');
    expect((await state(s)).messages).toBe(1);
    const path = `/my/tickets/${s.t.id}/messages`;
    for (const url of ['/me', `/my/tickets/${s.t.id}`, path]) {
      const res = await http().get(url).set(s.guest).expect(401);
      expect(res.body.code).toBe('TICKET_CLOSED');
      expect(res.body).not.toHaveProperty('data');
      expect(res.body).not.toHaveProperty('subject');
    }
    await http().get(path).set(s.customer).expect(200);
  });

  it('yetkisiz roller, başka şirket ve başka requester erişemez', async () => {
    const s = await setup();
    const other = await setup();
    const sameCompany = await seed.ticket(s.a.id, null);
    const paths = [
      `/tickets/${s.t.id}/messages`,
      `/my/tickets/${s.t.id}/messages`,
    ];
    const call = async (path: string, auth: Auth, status: number) => {
      await http().get(path).set(auth).expect(status);
      await http().post(path).set(auth).send({ content: 'x' }).expect(status);
    };
    for (const auth of [s.customer, s.guest]) {
      await call(paths[0], auth, 403);
    }
    // Founder okur, yazamaz.
    await http().get(paths[0]).set(s.a.auth).expect(200);
    await http()
      .post(paths[0])
      .set(s.a.auth)
      .send({ content: 'x' })
      .expect(403);
    await call(paths[1], s.a.auth, 403);
    await call(paths[1], s.staff, 403);
    await call(paths[0], {}, 401);
    await call(paths[1], {}, 401);
    await call(paths[0], other.staff, 404);
    await call(paths[1], other.customer, 404);
    await call(paths[1], other.guest, 404);
    await call(`/my/tickets/${sameCompany.id}/messages`, s.customer, 404);
    await call(`/my/tickets/${sameCompany.id}/messages`, s.guest, 404);
    await call('/my/tickets/bozuk/messages', s.guest, 404);
    expect((await state(s)).messages).toBe(1);
  });

  it.each(['ticket adresi', 'güncel müşteri adresi'])(
    'engel %s için geçerlidir; okuma ve personel mesajı sürer',
    async (which) => {
      const s = await setup();
      await move(s, 'RESOLVED');
      let email = s.t.email;
      if (which === 'güncel müşteri adresi') {
        email = 'yeni@x.com';
        await seed.sql('UPDATE customers SET email=$2 WHERE id=$1', [
          s.customerId,
          email,
        ]);
      }
      await http()
        .post('/blocked-emails')
        .set(s.a.auth)
        .send({ email })
        .expect(201);
      await myPost(s, s.customer).expect(403);
      await myPost(s, s.guest).expect(403);
      const after = await state(s);
      expect(after.ticket.status).toBe('RESOLVED');
      expect(after.messages).toBe(1);
      await http()
        .get(`/my/tickets/${s.t.id}/messages`)
        .set(s.customer)
        .expect(200);
      await staffPost(s).expect(201);
    },
  );

  it('bildirim yazılamazsa mesaj ve yeniden açma geri alınır', async () => {
    const s = await setup();
    await move(s, 'RESOLVED');
    const before = await state(s);
    await seed.sql(`CREATE FUNCTION test_fail() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END $$`);
    await seed.sql(`CREATE TRIGGER test_fail BEFORE INSERT ON
      email_notifications FOR EACH ROW EXECUTE FUNCTION test_fail()`);
    try {
      await myPost(s).expect(500);
    } finally {
      await seed.sql('DROP TRIGGER test_fail ON email_notifications');
      await seed.sql('DROP FUNCTION test_fail()');
    }
    expect(await state(s)).toEqual(before);
  });

  it('eşzamanlı iki cevap tek yeniden açma kaydı üretir', async () => {
    const s = await setup();
    await move(s, 'RESOLVED');
    const statuses = await queued(context, s.a.id, [
      () => myPost(s, s.customer),
      () => myPost(s, s.guest),
    ]);
    expect(statuses).toEqual([201, 201]);
    expect((await state(s)).history).toBe(3);
  });

  it.each([
    ['engelleme', 'customer', 403],
    ['şirket pasifleştirme', 'customer', 409],
    ['şirket pasifleştirme', 'staff', 409],
    ['çalışan pasifleştirme', 'staff', 403],
  ])('bekleyen istekte %s: %s reddedilir', async (change, who, status) => {
    const s = await setup();
    const statuses = await queued(context, s.a.id, [
      () =>
        change === 'engelleme'
          ? http()
              .post('/blocked-emails')
              .set(s.a.auth)
              .send({ email: s.t.email })
          : change === 'şirket pasifleştirme'
            ? http().delete(`/companies/${s.a.id}`).set(s.a.auth)
            : http().delete(`/users/${s.employee}`).set(s.a.auth),
      () => (who === 'staff' ? staffPost(s) : myPost(s)),
    ]);
    expect(statuses[1]).toBe(status);
    expect((await state(s)).messages).toBe(1);
  });

  it('kilitte beklerken kapatılan tickete mesaj yazılamaz', async () => {
    const s = await setup();
    const lock = context.db.createQueryRunner();
    await lock.startTransaction();
    await lock.query('SELECT 1 FROM companies WHERE id=$1 FOR UPDATE', [
      s.a.id,
    ]);
    const pending = Promise.resolve(myPost(s).then((r) => r.status));
    try {
      await vi.waitFor(async () => {
        const [{ count }] = await seed.sql(
          `SELECT count(*)::int count FROM pg_stat_activity
           WHERE datname=current_database() AND wait_event_type='Lock'`,
        );
        expect(count).toBe(1);
      });
      await lock.query(
        `UPDATE tickets SET status='CLOSED', closed_at=now() WHERE id=$1`,
        [s.t.id],
      );
      await lock.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,'OPEN','CLOSED','USER',$3)`,
        [s.a.id, s.t.id, s.employee],
      );
    } finally {
      await lock.commitTransaction();
      await lock.release();
    }
    expect(await pending).toBe(409);
    expect((await state(s)).messages).toBe(1);
  });
});
