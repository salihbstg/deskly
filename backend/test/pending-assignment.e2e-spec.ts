import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit.js';
import { VerificationPurpose } from '../src/email/enums/verification-purpose.enum.js';
import { TokenService } from '../src/email/services/token.service.js';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Bekleyen ticket ataması (e2e)', () => {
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

  const employee = async (
    companyId: string,
    { active = true, lastAssigned = null as string | null } = {},
  ) => {
    const email = `p${++sequence}@x.com`;
    const id = await seed.user(companyId, 'EMPLOYEE', email);
    await seed.sql(
      'UPDATE users SET is_active=$2, last_assigned_at=$3 WHERE id=$1',
      [id, active, lastAssigned],
    );
    return { id, email };
  };
  const addEmployee = async (auth: Record<string, string>) => {
    const email = `p${++sequence}@x.com`;
    const res = await http()
      .post('/users')
      .set(auth)
      .send({ email, fullName: 'Y' })
      .expect(201);
    return { id: res.body.id as string, email };
  };
  const close = (companyId: string, ticketId: string, actorId: string) =>
    context.db.transaction(async (m) => {
      await m.query(
        `UPDATE tickets SET status='CLOSED', closed_at=now() WHERE id=$1`,
        [ticketId],
      );
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,'OPEN','CLOSED','USER',$3)`,
        [companyId, ticketId, actorId],
      );
    });

  const assignees = async (ids: string[]) => {
    const rows = await seed.sql(
      'SELECT id, assignee_id FROM tickets WHERE id = ANY($1)',
      [ids],
    );
    return ids.map(
      (id) =>
        rows.find((r: { id: string }) => r.id === id)!.assignee_id as string,
    );
  };
  const history = (companyId: string) =>
    seed.sql(
      `SELECT ticket_id t, previous_assignee_id p, new_assignee_id n, method, reason
       FROM ticket_assignment_history WHERE company_id=$1`,
      [companyId],
    );
  const assignedMails = (companyId: string) =>
    seed.sql(
      `SELECT ticket_id t, recipient_email r FROM email_notifications
       WHERE company_id=$1 AND type='TICKET_ASSIGNED'`,
      [companyId],
    );
  const byTicket = <T extends { t: string }>(rows: T[]) =>
    [...rows].sort((x, y) => x.t.localeCompare(y.t));

  /** Atama geçmişi ve e-posta, verilen ticket → çalışan eşlemesiyle birebir. */
  const expectDistributed = async (
    companyId: string,
    owners: [string, { id: string; email: string }][],
  ) => {
    expect(await assignees(owners.map(([id]) => id))).toEqual(
      owners.map(([, owner]) => owner.id),
    );
    expect(byTicket(await history(companyId))).toEqual(
      byTicket(
        owners.map(([t, owner]) => ({
          t,
          p: null,
          n: owner.id,
          method: 'AUTO',
          reason: 'PENDING_BACKLOG',
        })),
      ),
    );
    expect(byTicket(await assignedMails(companyId))).toEqual(
      byTicket(owners.map(([t, owner]) => ({ t, r: owner.email }))),
    );
  };

  it('ilk aktif Employee bekleyenlerin tamamını alır; sonraki dağılımı değiştirmez', async () => {
    const a = await seed.company();
    const tickets: string[] = [];
    for (let i = 0; i < 3; i++) {
      tickets.push((await seed.ticket(a.id, null)).id);
    }

    const first = await addEmployee(a.auth);
    await addEmployee(a.auth);

    await expectDistributed(
      a.id,
      tickets.map((t) => [t, first]),
    );
  });

  it('createdAt, eşitlikte id sırasıyla dönüşümlü dağıtır; kapsam dışına dokunmaz', async () => {
    const a = await seed.company();
    const b = await seed.company();
    // Aktif Employee varken bekleyen ticket olağan akışta oluşmaz; dağıtım
    // sırasının atananlardan okunabilmesi için doğrudan yazılır.
    const older = await employee(a.id, { lastAssigned: '2026-01-01' });
    const newer = await employee(a.id, { lastAssigned: '2026-02-01' });
    const at = (hour: number) => `2026-03-01T${hour}:00:00Z`;
    const pending = async (createdAt: string, id?: string) =>
      (await seed.ticket(a.id, null, { createdAt, id })).id;

    // Eşit createdAt: büyük id önce yazılır, küçük id önce dağıtılmalıdır.
    const [low, high] = [randomUUID(), randomUUID()].sort();
    const last = await pending(at(12));
    await pending(at(11), high);
    await pending(at(11), low);
    const earliest = await pending(at(10));

    const assigned = await seed.ticket(a.id, newer.id);
    const closed = await seed.ticket(a.id, null, { createdAt: at(10) });
    await close(a.id, closed.id, older.id);
    const foreign = await seed.ticket(b.id, null, { createdAt: at(10) });

    const added = await addEmployee(a.auth);

    await expectDistributed(a.id, [
      [earliest, added],
      [low, older],
      [high, newer],
      [last, added],
    ]);
    expect(await assignees([assigned.id, closed.id, foreign.id])).toEqual([
      newer.id,
      null,
      null,
    ]);
    expect(await history(b.id)).toEqual([]);
    expect(await assignedMails(b.id)).toEqual([]);

    // Dönüşüm dağıtımın bıraktığı yerden sürer: sıradaki en eski atanan.
    await seed.sql(
      `UPDATE companies SET customer_access_mode='OPEN' WHERE id=$1`,
      [a.id],
    );
    const next = await (await guestTicket(a.id))().expect(201);
    expect(await assignees([next.body.id])).toEqual([older.id]);
  });

  it('Founder → Employee geçişi bekleyenleri dağıtır', async () => {
    const a = await seed.company();
    const second = await seed.user(a.id, 'FOUNDER', `p${++sequence}@x.com`);
    const tickets = [
      (await seed.ticket(a.id, null)).id,
      (await seed.ticket(a.id, null)).id,
    ];

    await http()
      .patch(`/users/${second}/role`)
      .set(a.auth)
      .send({ role: 'EMPLOYEE' })
      .expect(200);

    const [{ email }] = await seed.sql('SELECT email FROM users WHERE id=$1', [
      second,
    ]);
    await expectDistributed(
      a.id,
      tickets.map((t) => [t, { id: second, email }]),
    );
  });

  /** Gerçek misafir akışıyla ticket açan istek. */
  async function guestTicket(companyId: string) {
    const [{ id: categoryId }] = await seed.sql(
      `INSERT INTO categories(company_id,name) VALUES ($1,$2) RETURNING id`,
      [companyId, `k${++sequence}`],
    );
    const { raw } = await context.app
      .get(TokenService, { strict: false })
      .issue(context.app.get(DataSource).manager, {
        companyId,
        email: `g${++sequence}@x.com`,
        purpose: VerificationPurpose.TICKET_CREATION,
        ticketId: null,
      });
    return () =>
      http().post('/tickets').send({
        categoryId,
        subject: 'Konu',
        message: 'Mesaj',
        verificationToken: raw,
      });
  }

  it.each(['ticket', 'aktifleştirme'])(
    'eşzamanlı ticket açma ve aktifleştirme (önce %s): ticket sahipsiz kalmaz',
    async (first) => {
      const a = await seed.company();
      await seed.sql(
        `UPDATE companies SET customer_access_mode='OPEN' WHERE id=$1`,
        [a.id],
      );
      const passive = await employee(a.id, { active: false });
      const create = await guestTicket(a.id);
      const activate = () =>
        http().post(`/users/${passive.id}/activate`).set(a.auth);

      const statuses = await queued(
        context,
        a.id,
        first === 'ticket' ? [create, activate] : [activate, create],
      );
      expect(statuses.sort((x, y) => x - y)).toEqual([200, 201]);

      const tickets = await seed.sql(
        'SELECT assignee_id FROM tickets WHERE company_id=$1',
        [a.id],
      );
      expect(tickets).toEqual([{ assignee_id: passive.id }]);
      expect(await history(a.id)).toHaveLength(1);
      expect(await assignedMails(a.id)).toHaveLength(1);
    },
  );

  it('iki eşzamanlı aktifleştirme her ticket’ı tek kez atar', async () => {
    const a = await seed.company();
    const one = await employee(a.id, { active: false });
    const two = await employee(a.id, { active: false });
    const tickets = [
      (await seed.ticket(a.id, null)).id,
      (await seed.ticket(a.id, null)).id,
    ];
    const activate = (id: string) => () =>
      http().post(`/users/${id}/activate`).set(a.auth);

    const statuses = await queued(context, a.id, [
      activate(one.id),
      activate(two.id),
    ]);
    expect(statuses).toEqual([200, 200]);

    await expectDistributed(
      a.id,
      tickets.map((t) => [t, one]),
    );
  });

  it('dağıtım yarıda hata verirse aktifleştirme dahil her şey geri alınır', async () => {
    const a = await seed.company();
    const passive = await employee(a.id, { active: false });
    const tickets = [
      (await seed.ticket(a.id, null)).id,
      (await seed.ticket(a.id, null)).id,
    ];
    // İlk ticket işlenir, ikincisinin geçmiş kaydı hata verir.
    await seed.sql(`CREATE FUNCTION test_fail() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        IF EXISTS (SELECT 1 FROM ticket_assignment_history
                   WHERE company_id = NEW.company_id) THEN
          RAISE EXCEPTION 'test';
        END IF;
        RETURN NEW;
      END $$`);
    await seed.sql(`CREATE TRIGGER test_fail BEFORE INSERT ON
      ticket_assignment_history FOR EACH ROW EXECUTE FUNCTION test_fail()`);
    try {
      await http()
        .post(`/users/${passive.id}/activate`)
        .set(a.auth)
        .expect(500);
    } finally {
      await seed.sql('DROP FUNCTION test_fail() CASCADE');
    }

    const [user] = await seed.sql(
      'SELECT is_active, last_assigned_at FROM users WHERE id=$1',
      [passive.id],
    );
    expect(user).toEqual({ is_active: false, last_assigned_at: null });
    expect(await assignees(tickets)).toEqual([null, null]);
    expect(await history(a.id)).toEqual([]);
    expect(await assignedMails(a.id)).toEqual([]);
  });

  it('pasif şirkette ticket açılamaz', async () => {
    const a = await seed.company();
    await seed.sql(
      `UPDATE companies SET customer_access_mode='OPEN' WHERE id=$1`,
      [a.id],
    );
    const create = await guestTicket(a.id);
    await http().delete(`/companies/${a.id}`).set(a.auth).expect(204);

    const res = await create().expect(409);
    expect(res.body.code).toBe('COMPANY_INACTIVE');
    expect(
      await seed.sql('SELECT 1 FROM tickets WHERE company_id=$1', [a.id]),
    ).toEqual([]);
  });
});
