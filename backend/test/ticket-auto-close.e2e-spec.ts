import request from 'supertest';
import { RateLimitService } from '../src/common/rate-limit.js';
import {
  AUTO_CLOSE_COMPANIES,
  AUTO_CLOSE_TICKETS,
  TicketAutoCloseService,
} from '../src/ticket/services/ticket-auto-close.service.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Otomatik ticket kapanma (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let service: TicketAutoCloseService;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
    service = context.app.get(TicketAutoCloseService, { strict: false });
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(() => {
    context.app.get(RateLimitService, { strict: false })['windows'].clear();
  });

  const http = () => request(context.app.getHttpServer());

  const company = async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    return { ...a, employee, staff: await seed.bearer(employee, a.id) };
  };
  type Company = Awaited<ReturnType<typeof company>>;

  const status = (c: Company, ticketId: string, to: string) =>
    http()
      .patch(`/tickets/${ticketId}/status`)
      .set(c.staff)
      .send({ status: to })
      .expect(200);

  /** API ile çözülmüş ticket; çözülme bildirimi sayımı karıştırmasın. */
  const resolved = async (c: Company) => {
    const t = await seed.ticket(c.id, c.employee);
    await status(c, t.id, 'RESOLVED');
    await seed.sql('DELETE FROM email_notifications WHERE ticket_id=$1', [
      t.id,
    ]);
    return t;
  };
  /** Saati ilerletmek yerine çözülme zamanını geriye alır. */
  const age = (ticketId: string, hours: number) =>
    seed.sql(
      `UPDATE tickets SET resolved_at = resolved_at - make_interval(hours => $2),
                          auto_close_at = auto_close_at - make_interval(hours => $2)
       WHERE id=$1`,
      [ticketId, hours],
    );
  const expired = async (c: Company) => {
    const t = await resolved(c);
    await age(t.id, 25);
    return t;
  };
  const guest = (c: Company, ticketId: string) =>
    seed.sign({ sub: ticketId, ticketId, companyId: c.id, type: 'guest' });
  /** `auth` kilit beklenirken açılmasın diye önceden verilebilir. */
  const reply = async (
    c: Company,
    ticketId: string,
    auth?: { Authorization: string },
  ) =>
    http()
      .post(`/my/tickets/${ticketId}/messages`)
      .set(auth ?? (await guest(c, ticketId)))
      .send({ content: 'devam' });

  const ticket = async (id: string) =>
    (
      await seed.sql(
        `SELECT status, resolved_at, auto_close_at, closed_at, updated_at
         FROM tickets WHERE id=$1`,
        [id],
      )
    )[0];
  const systemHistory = (id: string) =>
    seed.sql(
      `SELECT previous_status, new_status, changed_by_user_id, changed_by_email
       FROM ticket_status_history WHERE ticket_id=$1 AND actor_type='SYSTEM'`,
      [id],
    );
  const statusMails = (id: string) =>
    seed.sql(
      `SELECT recipient_email r, status FROM email_notifications
       WHERE ticket_id=$1 AND type='STATUS_CHANGED'`,
      [id],
    );
  /** Kilit bekleyen bağlantı sayısı beklenene ulaşana dek bekler. */
  const waitForLockWaiters = (expected: number) =>
    vi.waitFor(async () => {
      const [{ count }] = await seed.sql(
        `SELECT count(*)::int count FROM pg_stat_activity
         WHERE datname=current_database() AND wait_event_type='Lock'`,
      );
      expect(count).toBe(expected);
    });

  it('süresi dolan ticket kapanır; resolvedAt korunur, tek SYSTEM kaydı ve durum e-postası yazılır', async () => {
    const c = await company();
    const t = await expired(c);
    const before = await ticket(t.id);

    expect(await service.closeDue()).toEqual({
      closed: 1,
      companies: 1,
      skipped: 0,
      failed: 0,
    });

    const after = await ticket(t.id);
    expect(after).toMatchObject({
      status: 'CLOSED',
      resolved_at: before.resolved_at,
      auto_close_at: null,
    });
    expect(after.closed_at).not.toBeNull();
    expect(after.updated_at.getTime()).toBeGreaterThan(
      before.updated_at.getTime(),
    );
    expect(await systemHistory(t.id)).toEqual([
      {
        previous_status: 'RESOLVED',
        new_status: 'CLOSED',
        changed_by_user_id: null,
        changed_by_email: null,
      },
    ]);
    expect(await statusMails(t.id)).toEqual([
      { r: t.email, status: 'PENDING' },
    ]);

    // Kapanmış ticket yeniden işlenmez.
    expect((await service.closeDue()).closed).toBe(0);
    expect(await systemHistory(t.id)).toHaveLength(1);
    expect(await statusMails(t.id)).toHaveLength(1);
  });

  it('süresi dolmayan RESOLVED ile OPEN, IN_PROGRESS ve CLOSED ticketlara dokunulmaz', async () => {
    const c = await company();
    const almost = await resolved(c);
    await age(almost.id, 23);
    const open = await seed.ticket(c.id, c.employee);
    const progress = await seed.ticket(c.id, c.employee);
    await status(c, progress.id, 'IN_PROGRESS');
    const closed = await seed.ticket(c.id, c.employee);
    await status(c, closed.id, 'CLOSED');
    const ids = [almost.id, open.id, progress.id, closed.id];
    const snapshot = async () => ({
      tickets: await seed.sql(
        `SELECT id, status, resolved_at, auto_close_at, closed_at, updated_at
         FROM tickets WHERE id = ANY($1) ORDER BY id`,
        [ids],
      ),
      history: await seed.sql(
        'SELECT count(*)::int n FROM ticket_status_history WHERE ticket_id = ANY($1)',
        [ids],
      ),
      mails: await seed.sql(
        'SELECT count(*)::int n FROM email_notifications WHERE ticket_id = ANY($1)',
        [ids],
      ),
    });
    const before = await snapshot();

    await service.closeDue();

    expect(await snapshot()).toEqual(before);
  });

  it('pasif şirketin ticketı kapanmaz; aynı turda aktif şirketinki kapanır', async () => {
    const active = await company();
    const passive = await company();
    const a = await expired(active);
    const p = await expired(passive);
    await http()
      .delete(`/companies/${passive.id}`)
      .set(passive.auth)
      .expect(204);

    await service.closeDue();

    expect((await ticket(a.id)).status).toBe('CLOSED');
    expect((await ticket(p.id)).status).toBe('RESOLVED');
    expect(await systemHistory(p.id)).toEqual([]);
    expect(await statusMails(p.id)).toEqual([]);
  });

  it('şirket süreleri ayrı uygulanır; ayar değişikliği yalnızca sonraki çözümleri etkiler', async () => {
    const short = await company();
    const standard = await company();
    const hours = async (id: string) => {
      const [{ h }] = await seed.sql(
        `SELECT extract(epoch FROM auto_close_at - resolved_at) / 3600 AS h
         FROM tickets WHERE id=$1`,
        [id],
      );
      return Number(h);
    };
    const earlier = await resolved(short);

    await http()
      .patch(`/companies/${short.id}`)
      .set(short.auth)
      .send({ autoCloseHours: 169 })
      .expect(400);
    await http()
      .patch(`/companies/${short.id}`)
      .set(short.auth)
      .send({ autoCloseHours: 2 })
      .expect(200);
    const [{ auto_close_hours }] = await seed.sql(
      'SELECT auto_close_hours FROM companies WHERE id=$1',
      [short.id],
    );
    expect(auto_close_hours).toBe(2);

    const later = await resolved(short);
    const other = await resolved(standard);
    expect([
      await hours(earlier.id),
      await hours(later.id),
      await hours(other.id),
    ]).toEqual([24, 2, 24]);

    for (const t of [earlier, later, other]) await age(t.id, 3);
    await service.closeDue();

    expect((await ticket(later.id)).status).toBe('CLOSED');
    expect((await ticket(earlier.id)).status).toBe('RESOLVED');
    expect((await ticket(other.id)).status).toBe('RESOLVED');
  });

  it('süresi dolmuş ama işlenmemiş ticketa müşteri yazarsa ticket açılır ve kapanmaz', async () => {
    const c = await company();
    const t = await expired(c);

    expect((await reply(c, t.id)).status).toBe(201);
    expect(await ticket(t.id)).toMatchObject({
      status: 'OPEN',
      resolved_at: null,
      auto_close_at: null,
    });

    await service.closeDue();
    expect((await ticket(t.id)).status).toBe('OPEN');
    expect(await systemHistory(t.id)).toEqual([]);
  });

  it('Employee mesajı süreyi değiştirmez; ticket süresi dolunca kapanır', async () => {
    const c = await company();
    const t = await resolved(c);
    const before = await ticket(t.id);

    await http()
      .post(`/tickets/${t.id}/messages`)
      .set(c.staff)
      .send({ content: 'bilgi' })
      .expect(201);
    expect(await ticket(t.id)).toMatchObject({
      status: 'RESOLVED',
      resolved_at: before.resolved_at,
      auto_close_at: before.auto_close_at,
    });

    await age(t.id, 25);
    await service.closeDue();
    expect((await ticket(t.id)).status).toBe('CLOSED');
  });

  it('şirket satırı kilitliyse şirket ertelenir, kilit bırakılınca kapatılır', async () => {
    const c = await company();
    const t = await expired(c);
    const lock = context.db.createQueryRunner();
    await lock.startTransaction();
    try {
      await lock.query(
        'SELECT 1 FROM companies WHERE id=$1 FOR NO KEY UPDATE',
        [c.id],
      );
      expect(await service.closeDue()).toMatchObject({ closed: 0, skipped: 1 });
      expect((await ticket(t.id)).status).toBe('RESOLVED');
    } finally {
      await lock.commitTransaction();
      await lock.release();
    }

    expect(await service.closeDue()).toMatchObject({ closed: 1, skipped: 0 });
  });

  it('kapanış sürerken gelen müşteri mesajı şirket kilidinde bekler ve 409 alır', async () => {
    const c = await company();
    const t = await expired(c);
    const auth = await guest(c, t.id);
    // Kapanış, SYSTEM geçmiş kaydını yazarken (şirket ve ticket kilitliyken)
    // testin tuttuğu advisory lock'ta bekletilir.
    const gate = context.db.createQueryRunner();
    await gate.connect();
    await gate.query('SELECT pg_advisory_lock(4242)');
    await seed.sql(`CREATE FUNCTION test_gate() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        PERFORM pg_advisory_xact_lock(4242);
        RETURN NEW;
      END $$`);
    await seed.sql(`CREATE TRIGGER test_gate BEFORE INSERT ON
      ticket_status_history FOR EACH ROW WHEN (NEW.actor_type = 'SYSTEM')
      EXECUTE FUNCTION test_gate()`);

    let closing: Promise<unknown> = Promise.resolve();
    let message: Promise<request.Response> | undefined;
    try {
      closing = service.closeDue();
      await waitForLockWaiters(1);
      message = Promise.resolve(reply(c, t.id, auth));
      await waitForLockWaiters(2);
    } finally {
      await gate.query('SELECT pg_advisory_unlock(4242)');
      await gate.release();
      await closing.catch(() => undefined);
      await seed.sql('DROP FUNCTION test_gate() CASCADE');
    }

    expect(await closing).toMatchObject({ closed: 1, failed: 0 });
    const res = await message!;
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('TICKET_CLOSED');
    expect((await ticket(t.id)).status).toBe('CLOSED');
    expect(
      await seed.sql('SELECT 1 FROM ticket_messages WHERE ticket_id=$1', [
        t.id,
      ]),
    ).toHaveLength(1);
  });

  it('eşzamanlı turlar her ticketı bir kez kapatır', async () => {
    const one = await company();
    const two = await company();
    const tickets = [
      await expired(one),
      await expired(one),
      await expired(two),
    ];

    const reports = await Promise.all([
      service.closeDue(),
      service.closeDue(),
      service.closeDue(),
    ]);

    const sum = (key: 'closed' | 'failed') =>
      reports.reduce((n, r) => n + r[key], 0);
    expect([sum('closed'), sum('failed')]).toEqual([3, 0]);
    for (const t of tickets) {
      expect((await ticket(t.id)).status).toBe('CLOSED');
      expect(await systemHistory(t.id)).toHaveLength(1);
      expect(await statusMails(t.id)).toHaveLength(1);
    }
  });

  it('bir şirkette hata olursa yalnızca o şirketin işlemi geri alınır', async () => {
    const failing = await company();
    const healthy = await company();
    const f = await expired(failing);
    const h = await expired(healthy);
    // Son adım (bildirim) patlar: kapanış ve geçmiş de geri alınmalıdır.
    await seed.sql(`CREATE FUNCTION test_fail() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test'; END $$`);
    await seed.sql(`CREATE TRIGGER test_fail BEFORE INSERT ON email_notifications
      FOR EACH ROW WHEN (NEW.company_id = '${failing.id}'::uuid)
      EXECUTE FUNCTION test_fail()`);
    let report: unknown;
    try {
      report = await service.closeDue();
    } finally {
      await seed.sql('DROP FUNCTION test_fail() CASCADE');
    }

    expect(report).toMatchObject({ closed: 1, failed: 1 });
    expect(await ticket(f.id)).toMatchObject({
      status: 'RESOLVED',
      closed_at: null,
    });
    expect((await ticket(f.id)).auto_close_at).not.toBeNull();
    expect(await systemHistory(f.id)).toEqual([]);
    expect(await statusMails(f.id)).toEqual([]);
    expect((await ticket(h.id)).status).toBe('CLOSED');

    // Sorun giderilince sonraki tur kapatır.
    expect(await service.closeDue()).toMatchObject({ closed: 1, failed: 0 });
    expect((await ticket(f.id)).status).toBe('CLOSED');
  });

  it('şirket başına sınır aşılırsa en geç dolan sonraki tura kalır', async () => {
    const c = await company();
    const ids: string[] = [];
    for (let i = 0; i <= AUTO_CLOSE_TICKETS; i++) {
      ids.push((await seed.ticket(c.id, c.employee)).id);
    }
    // ids[0] en son dolan ticket'tır.
    await seed.sql(
      `WITH due AS (
         SELECT id, n FROM unnest($2::uuid[]) WITH ORDINALITY AS u(id, n)
       ), moved AS (
         UPDATE tickets t SET status='RESOLVED',
                resolved_at = now() - interval '2 days',
                auto_close_at = now() - make_interval(mins => due.n::int)
         FROM due WHERE t.company_id=$1 AND t.id=due.id RETURNING t.id
       )
       INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
       SELECT $1, id, 'OPEN', 'RESOLVED', 'USER', $3 FROM moved`,
      [c.id, ids, c.employee],
    );

    expect(await service.closeDue()).toMatchObject({
      closed: AUTO_CLOSE_TICKETS,
      companies: 1,
    });
    const open = await seed.sql(
      `SELECT id FROM tickets WHERE company_id=$1 AND status='RESOLVED'`,
      [c.id],
    );
    expect(open).toEqual([{ id: ids[0] }]);

    expect(await service.closeDue()).toMatchObject({ closed: 1 });
  });

  it('tur başına sınır aşılırsa en uzun bekleyen şirketler önce işlenir, kalan sonraki tura kalır', async () => {
    const created: { id: string; ticket: string; employee: string }[] = [];
    for (let i = 0; i <= AUTO_CLOSE_COMPANIES; i++) {
      const a = await seed.company();
      const employee = await seed.user(a.id);
      const t = await seed.ticket(a.id, employee);
      created.push({ id: a.id, ticket: t.id, employee });
    }
    // Süre sırası oluşturma sırasının tersidir; ilk oluşturulan en son dolar.
    // Sabit eski tarihler, dosyadaki diğer verilerden önce gelmeyi garantiler.
    const byAge = [...created].reverse();
    await seed.sql(
      `WITH due AS (
         SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::uuid[])
           WITH ORDINALITY AS u(company_id, ticket_id, employee_id, n)
       ), moved AS (
         UPDATE tickets t SET status='RESOLVED',
                resolved_at = timestamptz '2020-01-01',
                auto_close_at = timestamptz '2020-01-01' + make_interval(mins => due.n::int)
         FROM due WHERE t.company_id=due.company_id AND t.id=due.ticket_id
         RETURNING t.company_id, t.id, due.employee_id
       )
       INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
       SELECT company_id, id, 'OPEN', 'RESOLVED', 'USER', employee_id FROM moved`,
      [
        byAge.map((c) => c.id),
        byAge.map((c) => c.ticket),
        byAge.map((c) => c.employee),
      ],
    );

    expect(await service.closeDue()).toEqual({
      closed: AUTO_CLOSE_COMPANIES,
      companies: AUTO_CLOSE_COMPANIES,
      skipped: 0,
      failed: 0,
    });
    // Şirketler sırayla ayrı transaction'da işlenir; geçmiş zamanı işlem sırasıdır.
    const order = await seed.sql(
      `SELECT company_id FROM ticket_status_history
       WHERE actor_type='SYSTEM' AND company_id = ANY($1) ORDER BY created_at`,
      [created.map((c) => c.id)],
    );
    expect(order.map((r: { company_id: string }) => r.company_id)).toEqual(
      byAge.slice(0, AUTO_CLOSE_COMPANIES).map((c) => c.id),
    );
    const last = byAge[AUTO_CLOSE_COMPANIES];
    expect((await ticket(last.ticket)).status).toBe('RESOLVED');
    expect(await systemHistory(last.ticket)).toEqual([]);

    await service.closeDue();
    expect((await ticket(last.ticket)).status).toBe('CLOSED');
    expect(await systemHistory(last.ticket)).toHaveLength(1);
  });

  it('TICKET_AUTO_CLOSE_ENABLED=false iken tur çalışmaz', async () => {
    const c = await company();
    const t = await expired(c);

    await service.tick();
    expect((await ticket(t.id)).status).toBe('RESOLVED');

    process.env.TICKET_AUTO_CLOSE_ENABLED = 'true';
    try {
      await service.tick();
    } finally {
      process.env.TICKET_AUTO_CLOSE_ENABLED = 'false';
    }
    expect((await ticket(t.id)).status).toBe('CLOSED');
  });
});
