import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { RateLimitService } from '../src/common/rate-limit.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { MAIL_TRANSPORT } from '../src/email/mail/mail-transport.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Status = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';

const HOURS = 5;

describe('Ticket durum yönetimi (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(() => {
    context.app.get(RateLimitService, { strict: false })['windows'].clear();
  });

  const http = () => request(context.app.getHttpServer());

  const setup = async () => {
    const a = await seed.company();
    await seed.sql('UPDATE companies SET auto_close_hours=$2 WHERE id=$1', [
      a.id,
      HOURS,
    ]);
    const employee = await seed.user(a.id);
    const t = await seed.ticket(a.id, employee);
    return { a, t, employee, staff: await seed.bearer(employee, a.id) };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;

  const patch = (
    s: Setup,
    status: unknown,
    auth: Record<string, string> = s.staff,
    id = s.t.id,
  ) => http().patch(`/tickets/${id}/status`).set(auth).send({ status });

  /** Ticket'ı API üzerinden istenen başlangıç durumuna getirir. */
  const at = async (status: Status) => {
    const s = await setup();
    if (status !== 'OPEN') await patch(s, status).expect(200);
    return s;
  };

  const row = async (s: Setup) =>
    (
      await seed.sql(
        `SELECT status, resolved_at, auto_close_at, closed_at
         FROM tickets WHERE id=$1`,
        [s.t.id],
      )
    )[0];
  const history = (s: Setup) =>
    seed.sql(
      `SELECT previous_status, new_status, actor_type, changed_by_user_id,
              changed_by_email
       FROM ticket_status_history WHERE ticket_id=$1 ORDER BY created_at`,
      [s.t.id],
    );
  const notifications = (s: Setup) =>
    seed.sql(
      `SELECT recipient_email, status FROM email_notifications
       WHERE ticket_id=$1 AND type='STATUS_CHANGED'`,
      [s.t.id],
    );
  const state = async (s: Setup) => ({
    ticket: await row(s),
    history: await history(s),
    notifications: await notifications(s),
  });

  it.each<[Status, Status]>([
    ['OPEN', 'IN_PROGRESS'],
    ['OPEN', 'RESOLVED'],
    ['OPEN', 'CLOSED'],
    ['IN_PROGRESS', 'RESOLVED'],
    ['IN_PROGRESS', 'CLOSED'],
  ])('%s → %s izinli', async (from, to) => {
    const s = await at(from);
    const before = await state(s);
    const started = Date.now();
    const res = await patch(s, to).expect(200);

    const ticket = await row(s);
    expect(res.body).toEqual({
      id: s.t.id,
      status: to,
      resolvedAt: ticket.resolved_at?.toISOString() ?? null,
      autoCloseAt: ticket.auto_close_at?.toISOString() ?? null,
      closedAt: ticket.closed_at?.toISOString() ?? null,
      updatedAt: expect.any(String),
    });
    if (to === 'RESOLVED') {
      expect(ticket.resolved_at.getTime()).toBeGreaterThanOrEqual(started - 1);
      expect(ticket.auto_close_at - ticket.resolved_at).toBe(HOURS * 3_600_000);
    } else {
      expect(ticket.resolved_at).toBeNull();
      expect(ticket.auto_close_at).toBeNull();
    }
    if (to === 'CLOSED') {
      expect(ticket.closed_at.getTime()).toBeGreaterThanOrEqual(started - 1);
    } else {
      expect(ticket.closed_at).toBeNull();
    }

    const entries = await history(s);
    expect(entries).toHaveLength(before.history.length + 1);
    expect(entries.at(-1)).toEqual({
      previous_status: from,
      new_status: to,
      actor_type: 'USER',
      changed_by_user_id: s.employee,
      changed_by_email: null,
    });
    const sent = await notifications(s);
    expect(sent).toHaveLength(before.notifications.length + 1);
    expect(sent.at(-1).recipient_email).toBe(s.t.email);
  });

  it.each<[Status, Status, string]>([
    ['IN_PROGRESS', 'OPEN', 'INVALID_STATUS_TRANSITION'],
    ['RESOLVED', 'OPEN', 'INVALID_STATUS_TRANSITION'],
    ['RESOLVED', 'IN_PROGRESS', 'INVALID_STATUS_TRANSITION'],
    ['RESOLVED', 'CLOSED', 'INVALID_STATUS_TRANSITION'],
    ['CLOSED', 'OPEN', 'TICKET_CLOSED'],
    ['CLOSED', 'IN_PROGRESS', 'TICKET_CLOSED'],
    ['CLOSED', 'RESOLVED', 'TICKET_CLOSED'],
  ])('%s → %s yasak', async (from, to, code) => {
    const s = await at(from);
    const before = await state(s);
    const res = await patch(s, to).expect(409);
    expect(res.body).toMatchObject({
      success: false,
      statusCode: 409,
      code,
      path: `/tickets/${s.t.id}/status`,
      requestId: res.headers['x-request-id'],
    });
    expect(await state(s)).toEqual(before);
  });

  it.each<Status>(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'])(
    'aynı duruma (%s) istek etkisizdir',
    async (status) => {
      const s = await at(status);
      const before = await state(s);
      const res = await patch(s, status).expect(200);
      expect(res.body.status).toBe(status);
      expect(await state(s)).toEqual(before);
    },
  );

  it('yetki ve şirket izolasyonu', async () => {
    const s = await setup();
    const other = await setup();
    const before = await state(s);
    const code = async (req: request.Test, status: number) =>
      (await req.expect(status)).body.code;

    expect(await code(patch(s, 'CLOSED', {}), 401)).toBe('UNAUTHORIZED');
    expect(await code(patch(s, 'CLOSED', s.a.auth), 403)).toBe('FORBIDDEN');
    const guest = await seed.sign({
      sub: s.t.id,
      ticketId: s.t.id,
      companyId: s.a.id,
      type: 'guest',
    });
    expect(await code(patch(s, 'CLOSED', guest), 403)).toBe('FORBIDDEN');
    expect(await code(patch(s, 'CLOSED', other.staff), 404)).toBe(
      'RESOURCE_NOT_FOUND',
    );
    expect(await code(patch(s, 'CLOSED', s.staff, randomUUID()), 404)).toBe(
      'RESOURCE_NOT_FOUND',
    );
    expect(await state(s)).toEqual(before);
  });

  it('geçersiz girdi doğrulama hatasıdır', async () => {
    const s = await setup();
    for (const status of ['DONE', 'closed', null, 1]) {
      const res = await patch(s, status).expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.details[0].field).toBe('status');
    }
    const res = await patch(s, 'CLOSED', s.staff, 'abc').expect(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('CLOSED ticket mesaj almaz', async () => {
    const s = await at('CLOSED');
    const res = await http()
      .post(`/tickets/${s.t.id}/messages`)
      .set(s.staff)
      .send({ content: 'x' })
      .expect(409);
    expect(res.body.code).toBe('TICKET_CLOSED');
  });

  it('API ile çözülen ticket müşteri yanıtıyla yeniden açılır', async () => {
    const s = await at('RESOLVED');
    const guest = await seed.sign({
      sub: s.t.id,
      ticketId: s.t.id,
      companyId: s.a.id,
      type: 'guest',
    });
    await http()
      .post(`/my/tickets/${s.t.id}/messages`)
      .set(guest)
      .send({ content: 'devam ediyor' })
      .expect(201);
    expect(await row(s)).toEqual({
      status: 'OPEN',
      resolved_at: null,
      auto_close_at: null,
      closed_at: null,
    });
    await patch(s, 'IN_PROGRESS').expect(200);
  });

  it.each(['ticket_status_history', 'email_notifications'])(
    '%s yazılamazsa her şey geri alınır',
    async (table) => {
      const s = await setup();
      const before = await state(s);
      await seed.sql(`CREATE FUNCTION test_fail() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'gizli'; END $$`);
      await seed.sql(`CREATE TRIGGER test_fail BEFORE INSERT ON ${table}
        FOR EACH ROW EXECUTE FUNCTION test_fail()`);
      try {
        const res = await patch(s, 'RESOLVED').expect(500);
        expect(res.body.code).toBe('INTERNAL_SERVER_ERROR');
        expect(res.text).not.toContain('gizli');
      } finally {
        await seed.sql('DROP FUNCTION test_fail() CASCADE');
      }
      expect(await state(s)).toEqual(before);
    },
  );

  it('eşzamanlı farklı geçişlerden yalnızca biri uygulanır', async () => {
    for (let i = 0; i < 5; i++) {
      const s = await setup();
      const results = await Promise.all([
        patch(s, 'RESOLVED'),
        patch(s, 'CLOSED'),
      ]);
      expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([
        200, 409,
      ]);
      const winner = results.find((r) => r.status === 200)!.body.status;
      expect((await row(s)).status).toBe(winner);
      expect(await history(s)).toHaveLength(2);
      expect(await notifications(s)).toHaveLength(1);
    }
  });

  it('eşzamanlı aynı geçiş tek kayıt üretir', async () => {
    const s = await setup();
    const results = await Promise.all(
      [0, 1, 2, 3].map(() => patch(s, 'IN_PROGRESS')),
    );
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(await history(s)).toHaveLength(2);
    expect(await notifications(s)).toHaveLength(1);
  });

  it('durum bildirimi outbox ile içeriksiz gönderilir', async () => {
    const s = await at('RESOLVED');
    const transport = context.app.get(MAIL_TRANSPORT, { strict: false });
    const worker = context.app.get(OutboxWorker, { strict: false });
    // Kuyrukta önceki testlerin kayıtları da vardır.
    for (let i = 0; i < 20; i++) await worker.processDue();
    const [sent] = await notifications(s);
    expect(sent.status).toBe('SENT');
    const mail = transport.sent.find(
      (m: { to: string; subject: string }) =>
        m.to === s.t.email && m.subject.includes('durumu'),
    );
    expect(mail.text).toMatch(
      new RegExp(
        `^Destek talebinizin durumu güncellendi\\.\\nTalebi görüntüle: \\S+/c/${s.a.id}/guest/tickets/${s.t.id}$`,
      ),
    );
  });
});
