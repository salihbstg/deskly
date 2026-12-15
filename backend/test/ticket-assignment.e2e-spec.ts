import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { MAIL_TRANSPORT } from '../src/email/mail/mail-transport.js';
import { Ticket } from '../src/ticket/entities/ticket.entity.js';
import { TicketAssignmentService } from '../src/ticket/services/ticket-assignment.service.js';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Manuel ticket ataması (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let sequence = 0;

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

  const employee = async (companyId: string) => {
    const email = `emp${++sequence}@x.com`;
    return { id: await seed.user(companyId, 'EMPLOYEE', email), email };
  };
  /** first ticket'ın sahibi, second ve third boştadır. */
  const setup = async () => {
    const a = await seed.company();
    const [first, second, third] = [
      await employee(a.id),
      await employee(a.id),
      await employee(a.id),
    ];
    const t = await seed.ticket(a.id, first.id);
    const staff = await seed.bearer(first.id, a.id);
    return { a, t, first, second, third, staff };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;

  const patch = (
    s: Setup,
    employeeId: unknown,
    auth: Record<string, string> = s.staff,
    ticketId = s.t.id,
  ) =>
    http()
      .patch(`/tickets/${ticketId}/assignment`)
      .set(auth)
      .send({ employeeId });

  const assignee = async (s: Setup) =>
    (await seed.sql('SELECT assignee_id FROM tickets WHERE id=$1', [s.t.id]))[0]
      .assignee_id as string | null;
  const history = (ticketId: string) =>
    seed.sql(
      `SELECT company_id, previous_assignee_id, new_assignee_id, method, reason,
              assigned_by_user_id
       FROM ticket_assignment_history WHERE ticket_id=$1 ORDER BY created_at`,
      [ticketId],
    );
  const notified = async (ticketId: string) =>
    (
      await seed.sql(
        `SELECT recipient_email FROM email_notifications
         WHERE ticket_id=$1 AND type='TICKET_ASSIGNED' ORDER BY created_at`,
        [ticketId],
      )
    ).map((n: { recipient_email: string }) => n.recipient_email);
  const state = async (s: Setup) => ({
    assignee: await assignee(s),
    history: await history(s.t.id),
    notified: await notified(s.t.id),
  });
  const queue = (companyId: string) =>
    seed.sql(
      'SELECT id, last_assigned_at FROM users WHERE company_id=$1 ORDER BY id',
      [companyId],
    );
  const manual = (s: Setup, from: string | null, to: string) => ({
    company_id: s.a.id,
    previous_assignee_id: from,
    new_assignee_id: to,
    method: 'MANUAL',
    reason: 'MANUAL',
    assigned_by_user_id: s.first.id,
  });

  it('atanmamış ticket atanır ve sonra devredilir', async () => {
    const s = await setup();
    await seed.sql('UPDATE tickets SET assignee_id=NULL WHERE id=$1', [s.t.id]);

    const res = await patch(s, s.second.id).expect(200);
    expect(res.body).toEqual({
      id: s.t.id,
      status: 'OPEN',
      assignee: { id: s.second.id, fullName: 'U' },
      updatedAt: expect.any(String),
    });
    await patch(s, s.third.id).expect(200);

    expect(await assignee(s)).toBe(s.third.id);
    expect(await history(s.t.id)).toEqual([
      manual(s, null, s.second.id),
      manual(s, s.second.id, s.third.id),
    ]);
    expect(await notified(s.t.id)).toEqual([s.second.email, s.third.email]);
  });

  it('RESOLVED ticket atanır; durum değişmez', async () => {
    const s = await setup();
    await http()
      .patch(`/tickets/${s.t.id}/status`)
      .set(s.staff)
      .send({ status: 'RESOLVED' })
      .expect(200);
    const res = await patch(s, s.second.id).expect(200);
    expect(res.body.status).toBe('RESOLVED');
    expect(await assignee(s)).toBe(s.second.id);
  });

  it('aynı çalışana tekrar atama etkisizdir (büyük harf dahil)', async () => {
    const s = await setup();
    const before = await state(s);
    for (const id of [s.first.id, s.first.id.toUpperCase()]) {
      const res = await patch(s, id).expect(200);
      expect(res.body.assignee.id).toBe(s.first.id);
    }
    expect(await state(s)).toEqual(before);
  });

  it('CLOSED ticket yeniden atanamaz', async () => {
    const s = await setup();
    await http()
      .patch(`/tickets/${s.t.id}/status`)
      .set(s.staff)
      .send({ status: 'CLOSED' })
      .expect(200);
    const before = await state(s);
    const res = await patch(s, s.second.id).expect(409);
    expect(res.body.code).toBe('TICKET_CLOSED');
    expect(await state(s)).toEqual(before);
  });

  it('atama kaldırılamaz; companyId istemciden alınmaz', async () => {
    const s = await setup();
    const other = await setup();
    const before = await state(s);
    for (const value of [null, undefined, '', 'abc']) {
      const res = await patch(s, value).expect(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.details[0].field).toBe('employeeId');
    }
    await http()
      .delete(`/tickets/${s.t.id}/assignment`)
      .set(s.staff)
      .expect(404);
    const res = await http()
      .patch(`/tickets/${s.t.id}/assignment`)
      .set(s.staff)
      .send({ employeeId: other.first.id, companyId: other.a.id })
      .expect(404);
    expect(res.body.code).toBe('ASSIGNEE_NOT_AVAILABLE');
    expect(await state(s)).toEqual(before);
  });

  it('uygun olmayan hedefler aynı yanıtı alır', async () => {
    const s = await setup();
    const other = await setup();
    await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [
      s.third.id,
    ]);
    const before = await state(s);
    const bodies = [];
    for (const id of [
      s.third.id,
      s.a.founderId,
      other.first.id,
      randomUUID(),
    ]) {
      const res = await patch(s, id).expect(404);
      bodies.push([res.body.code, res.body.message]);
    }
    expect(new Set(bodies.map(String)).size).toBe(1);
    expect(bodies[0][0]).toBe('ASSIGNEE_NOT_AVAILABLE');
    expect(await state(s)).toEqual(before);
  });

  it('yetki, şirket izolasyonu ve pasif şirket', async () => {
    const s = await setup();
    const other = await setup();
    const before = await state(s);
    const [{ id: customerId }] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name,email_verified_at)
       VALUES ($1,$2,'C',now()) RETURNING id`,
      [s.a.id, s.t.email],
    );
    const customer = await seed.bearer(customerId, s.a.id, 'customer');
    const guest = await seed.sign({
      sub: s.t.id,
      ticketId: s.t.id,
      companyId: s.a.id,
      type: 'guest',
    });
    await patch(s, s.second.id, {}).expect(401);
    for (const auth of [s.a.auth, customer, guest]) {
      const res = await patch(s, s.second.id, auth).expect(403);
      expect(res.body.code).toBe('FORBIDDEN');
    }
    // Başka şirketin çalışanı bu ticket'ı göremez.
    const foreign = await patch(s, other.second.id, other.staff).expect(404);
    expect(foreign.body.code).toBe('RESOURCE_NOT_FOUND');
    await patch(s, s.second.id, s.staff, randomUUID()).expect(404);

    await seed.sql('UPDATE companies SET is_active=false WHERE id=$1', [
      s.a.id,
    ]);
    await patch(s, s.second.id).expect(401);
    expect(await state(s)).toEqual(before);
  });

  it('dönüşüm sırasını etkilemez; geçmiş manuel/otomatik ayrılır', async () => {
    const s = await setup();
    const assignments = context.app.get(TicketAssignmentService, {
      strict: false,
    });
    const db = context.app.get(DataSource);
    const auto = async () => {
      const { id } = await seed.ticket(s.a.id, null);
      const next = await db.transaction(async (m) => {
        const ticket = await m.findOneByOrFail(Ticket, { id });
        return assignments.assignNew(m, ticket);
      });
      return { id, next };
    };
    // Sıra: first, second, third.
    const one = await auto();
    const before = await queue(s.a.id);

    await patch(s, s.second.id).expect(200);
    await patch(s, s.third.id).expect(200);
    expect(await queue(s.a.id)).toEqual(before);

    const two = await auto();
    const three = await auto();
    expect(new Set([one.next, two.next, three.next]).size).toBe(3);
    expect(await history(two.id)).toEqual([
      {
        company_id: s.a.id,
        previous_assignee_id: null,
        new_assignee_id: two.next,
        method: 'AUTO',
        reason: 'NEW_TICKET',
        assigned_by_user_id: null,
      },
    ]);
  });

  it.each(['ticket_assignment_history', 'email_notifications'])(
    '%s yazılamazsa atama geri alınır',
    async (table) => {
      const s = await setup();
      const before = await state(s);
      await seed.sql(`CREATE FUNCTION test_fail() RETURNS trigger
        LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'gizli'; END $$`);
      await seed.sql(`CREATE TRIGGER test_fail BEFORE INSERT ON ${table}
        FOR EACH ROW EXECUTE FUNCTION test_fail()`);
      try {
        const res = await patch(s, s.second.id).expect(500);
        expect(res.body.code).toBe('INTERNAL_SERVER_ERROR');
        expect(res.text).not.toContain('gizli');
      } finally {
        await seed.sql('DROP FUNCTION test_fail() CASCADE');
      }
      expect(await state(s)).toEqual(before);
    },
  );

  it('eşzamanlı iki atama şirket kilidinde sıraya girer', async () => {
    const s = await setup();
    const statuses = await queued(context, s.a.id, [
      () => patch(s, s.second.id),
      () => patch(s, s.third.id),
    ]);
    expect(statuses).toEqual([200, 200]);
    expect(await assignee(s)).toBe(s.third.id);
    expect(await history(s.t.id)).toEqual([
      manual(s, s.first.id, s.second.id),
      manual(s, s.second.id, s.third.id),
    ]);
    expect(await notified(s.t.id)).toEqual([s.second.email, s.third.email]);
  });

  it('önce pasifleştirme işlenirse atama reddedilir', async () => {
    const s = await setup();
    const statuses = await queued(context, s.a.id, [
      () => http().delete(`/users/${s.second.id}`).set(s.a.auth),
      () => patch(s, s.second.id),
    ]);
    expect(statuses).toEqual([204, 404]);
    expect(await assignee(s)).toBe(s.first.id);
    expect(await history(s.t.id)).toEqual([]);
  });

  it('önce atama işlenirse pasifleştirme ticket’ı devreder', async () => {
    const s = await setup();
    const statuses = await queued(context, s.a.id, [
      () => patch(s, s.second.id),
      () => http().delete(`/users/${s.second.id}`).set(s.a.auth),
    ]);
    expect(statuses).toEqual([200, 204]);
    expect(await assignee(s)).not.toBe(s.second.id);
    expect(
      (await history(s.t.id)).map((h: { reason: string }) => h.reason),
    ).toEqual(['MANUAL', 'ASSIGNEE_DEACTIVATED']);
  });

  it('şirket önce pasifleşirse atama uygulanmaz', async () => {
    const s = await setup();
    const statuses = await queued(context, s.a.id, [
      () => http().delete(`/companies/${s.a.id}`).set(s.a.auth),
      () => patch(s, s.second.id),
    ]);
    expect(statuses[1]).toBe(409);
    expect(await assignee(s)).toBe(s.first.id);
  });

  it('atama bildirimi outbox ile içeriksiz gönderilir', async () => {
    const s = await setup();
    await patch(s, s.second.id).expect(200);
    const worker = context.app.get(OutboxWorker, { strict: false });
    for (let i = 0; i < 20; i++) await worker.processDue();
    const mail = context.app
      .get(MAIL_TRANSPORT, { strict: false })
      .sent.find((m: { to: string }) => m.to === s.second.email);
    expect(mail.text).toMatch(
      new RegExp(
        `^Size yeni bir destek talebi atandı\\.\\nTalebi görüntüle: \\S+/c/${s.a.id}/staff/tickets/${s.t.id}$`,
      ),
    );
  });
});
