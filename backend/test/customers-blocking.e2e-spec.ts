import request from 'supertest';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Engelleme her ticket durumunda (e2e)', () => {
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

  /** Trigger'lar gereği durum ve geçmişi aynı transaction'da değişir. */
  const moveTo = (
    companyId: string,
    ticketId: string,
    employeeId: string,
    status: string,
  ) =>
    context.db.transaction(async (m) => {
      if (status === 'OPEN') return;
      const columns = {
        IN_PROGRESS: '',
        RESOLVED: `, resolved_at=now(), auto_close_at=now() + interval '7 days'`,
        CLOSED: ', closed_at=now()',
      }[status]!;
      await m.query(`UPDATE tickets SET status=$2${columns} WHERE id=$1`, [
        ticketId,
        status,
      ]);
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,'OPEN',$3,'USER',$4)`,
        [companyId, ticketId, status, employeeId],
      );
    });

  const snapshot = async (companyId: string) => {
    const rows: Record<string, unknown[]> = {};
    for (const table of [
      'tickets',
      'ticket_status_history',
      'ticket_assignment_history',
      'ticket_messages',
    ]) {
      rows[table] = await seed.sql(
        `SELECT * FROM ${table} WHERE company_id=$1 ORDER BY id`,
        [companyId],
      );
    }
    return rows;
  };

  describe.each(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'])(
    '%s ticket',
    (status) => {
      it.each(['/customers/:id/block', '/blocked-emails'])(
        '%s: engelleme ve kaldırma ticketı değiştirmez',
        async (path) => {
          const a = await seed.company();
          const employee = await seed.user(a.id);
          const ticket = await seed.ticket(a.id, employee);
          const customer = await http()
            .post('/customers')
            .set(a.auth)
            .send({ email: ticket.email, fullName: 'C' })
            .expect(201);
          await seed.sql('UPDATE tickets SET customer_id=$2 WHERE id=$1', [
            ticket.id,
            customer.body.id,
          ]);
          await moveTo(a.id, ticket.id, employee, status);
          const before = await snapshot(a.id);
          expect(before.tickets).toMatchObject([
            { status, assignee_id: employee },
          ]);
          const blocked = () =>
            seed.sql('SELECT email FROM blocked_emails WHERE company_id=$1', [
              a.id,
            ]);

          let unblock: string;
          if (path === '/blocked-emails') {
            const res = await http()
              .post(path)
              .set(a.auth)
              .send({ email: ticket.email })
              .expect(201);
            unblock = `/blocked-emails/${res.body.id}`;
          } else {
            unblock = path.replace(':id', customer.body.id);
            await http().post(unblock).set(a.auth).expect(200);
          }
          expect(await blocked()).toEqual([{ email: ticket.email }]);
          expect(await snapshot(a.id)).toEqual(before);

          await http().delete(unblock).set(a.auth).expect(204);
          expect(await blocked()).toEqual([]);
          expect(await snapshot(a.id)).toEqual(before);
        },
      );
    },
  );
});
