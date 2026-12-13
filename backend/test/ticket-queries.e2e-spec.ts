import request from 'supertest';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Employee ticket listeleme ve detay (e2e)', () => {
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

  const setup = async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    return { ...a, employee, staff: await seed.bearer(employee, a.id) };
  };
  /** Trigger'lar gereği durum ve geçmiş aynı transaction'da değişir. */
  const move = (
    companyId: string,
    ticketId: string,
    employeeId: string,
    from: string,
    to: 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED',
  ) =>
    context.db.transaction(async (m) => {
      const columns = {
        IN_PROGRESS: '',
        RESOLVED: `, resolved_at=now(), auto_close_at=now() + interval '1 day'`,
        CLOSED: ', closed_at=now(), auto_close_at=NULL',
      }[to];
      await m.query(`UPDATE tickets SET status=$2${columns} WHERE id=$1`, [
        ticketId,
        to,
      ]);
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,$3,$4,'USER',$5)`,
        [companyId, ticketId, from, to, employeeId],
      );
    });
  const list = async (auth: Record<string, string>, query: object = {}) =>
    (await http().get('/tickets').query(query).set(auth).expect(200)).body;
  const ids = (body: { data: { id: string }[] }) => body.data.map((t) => t.id);

  it('yalnızca kendi şirketinin ticketlarını createdAt DESC döndürür', async () => {
    const a = await setup();
    const b = await setup();
    const first = await seed.ticket(a.id, a.employee);
    const second = await seed.ticket(a.id, null);
    const foreign = await seed.ticket(b.id, b.employee);

    const body = await list(a.staff, { companyId: b.id });
    expect(ids(body)).toEqual([second.id, first.id]);
    expect(body.meta).toEqual({
      page: 1,
      limit: 10,
      total: 2,
      totalPages: 1,
    });
    expect(body.data[0]).toMatchObject({
      status: 'OPEN',
      requesterEmail: second.email,
      assignee: null,
      category: { name: second.email },
    });
    expect(body.data[1].assignee).toEqual({ id: a.employee, fullName: 'U' });
    await http().get(`/tickets/${foreign.id}`).set(a.staff).expect(404);
  });

  it('status, categoryId ve assigneeId filtreleri birlikte çalışır', async () => {
    const a = await setup();
    const b = await setup();
    const other = await seed.user(a.id);
    const mine = await seed.ticket(a.id, a.employee);
    const theirs = await seed.ticket(a.id, other);
    const free = await seed.ticket(a.id, null);
    const closed = await seed.ticket(a.id, a.employee);
    await move(a.id, closed.id, a.employee, 'OPEN', 'CLOSED');
    await seed.ticket(b.id, b.employee);

    expect(ids(await list(a.staff, { status: 'CLOSED' }))).toEqual([closed.id]);
    expect(ids(await list(a.staff, { assigneeId: other }))).toEqual([
      theirs.id,
    ]);
    expect(ids(await list(a.staff, { assigneeId: 'none' }))).toEqual([free.id]);
    expect(
      ids(await list(a.staff, { assigneeId: a.employee, status: 'OPEN' })),
    ).toEqual([mine.id]);
    // Başka şirketin çalışanı veya kategorisi sonuç vermez.
    expect(ids(await list(a.staff, { assigneeId: b.employee }))).toEqual([]);
    const [category] = await seed.sql(
      'SELECT category_id id FROM tickets WHERE id=$1',
      [mine.id],
    );
    expect(ids(await list(a.staff, { categoryId: category.id }))).toEqual([
      mine.id,
    ]);
    expect(ids(await list(b.staff, { categoryId: category.id }))).toEqual([]);
  });

  it('sayfalar ve geçersiz parametreleri reddeder', async () => {
    const a = await setup();
    const created = [];
    for (let i = 0; i < 3; i++) created.push(await seed.ticket(a.id, null));
    const second = await list(a.staff, { page: 2, limit: 2 });
    expect(ids(second)).toEqual([created[0].id]);
    expect(second.meta).toEqual({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect((await list(a.staff, { page: 9 })).data).toEqual([]);
    for (const query of [
      { limit: 101 },
      { page: 0 },
      { status: 'BOZUK' },
      { categoryId: 'x' },
      { assigneeId: '' },
    ]) {
      await http().get('/tickets').query(query).set(a.staff).expect(400);
    }
    await http().get('/tickets/bozuk').set(a.staff).expect(400);
  });

  it('detay mesaj ve geçmişleri sırayla verir; hassas alan içermez', async () => {
    const a = await setup();
    const t = await seed.ticket(a.id, null);
    const customer = await http()
      .post('/customers')
      .set(a.auth)
      .send({ email: t.email, fullName: 'Can' })
      .expect(201);
    await seed.sql(
      `UPDATE customers SET external_id='gizli-dis-kimlik' WHERE id=$1`,
      [customer.body.id],
    );
    await seed.sql('UPDATE tickets SET customer_id=$2 WHERE id=$1', [
      t.id,
      customer.body.id,
    ]);
    await seed.sql(
      `INSERT INTO ticket_messages(company_id,ticket_id,sender_type,sender_user_id,body)
       VALUES ($1,$2,'EMPLOYEE',$3,'yanıt')`,
      [a.id, t.id, a.employee],
    );
    await seed.sql(
      `INSERT INTO ticket_assignment_history(company_id,ticket_id,new_assignee_id,method,reason)
       VALUES ($1,$2,$3,'AUTO','NEW_TICKET')`,
      [a.id, t.id, a.employee],
    );
    await seed.sql(
      `INSERT INTO ticket_assignment_history(company_id,ticket_id,previous_assignee_id,method,reason)
       VALUES ($1,$2,$3,'AUTO','ASSIGNEE_DEACTIVATED')`,
      [a.id, t.id, a.employee],
    );
    await seed.sql('UPDATE tickets SET assignee_id=$2 WHERE id=$1', [
      t.id,
      a.employee,
    ]);
    await move(a.id, t.id, a.employee, 'OPEN', 'IN_PROGRESS');
    await move(a.id, t.id, a.employee, 'IN_PROGRESS', 'RESOLVED');

    const res = await http().get(`/tickets/${t.id}`).set(a.staff).expect(200);
    const person = { id: a.employee, fullName: 'U' };
    expect(res.body).toMatchObject({
      status: 'RESOLVED',
      requester: {
        email: t.email,
        customerId: customer.body.id,
        fullName: 'Can',
      },
      assignee: person,
      messages: [
        { senderType: 'CUSTOMER', senderEmail: t.email, sender: null },
        { senderType: 'EMPLOYEE', sender: person, body: 'yanıt' },
      ],
      assignmentHistory: [
        { reason: 'NEW_TICKET', previousAssignee: null, newAssignee: person },
        { reason: 'ASSIGNEE_DEACTIVATED', newAssignee: null },
      ],
      statusHistory: [
        { previousStatus: null, newStatus: 'OPEN', changedByEmail: t.email },
        { newStatus: 'IN_PROGRESS', changedBy: person },
        { newStatus: 'RESOLVED', changedBy: person },
      ],
    });
    for (const key of ['createdAt', 'updatedAt', 'resolvedAt', 'autoCloseAt']) {
      expect(res.body[key]).toEqual(expect.any(String));
    }
    expect(JSON.stringify(res.body)).not.toMatch(
      /password|token|hash|externalId|gizli-dis-kimlik|lastAssignedAt|companyId|"role"/i,
    );

    const closed = await seed.ticket(a.id, null);
    await move(a.id, closed.id, a.employee, 'OPEN', 'CLOSED');
    await http().get(`/tickets/${closed.id}`).set(a.staff).expect(200);
  });

  it('Founder, Customer, Guest, pasif ve kimliksiz erişemez', async () => {
    const a = await setup();
    const t = await seed.ticket(a.id, null);
    const [customer] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name)
       VALUES ($1,'k@x.com','K') RETURNING id`,
      [a.id],
    );
    const guest = await seed.sign({
      sub: t.id,
      ticketId: t.id,
      companyId: a.id,
      type: 'guest',
    });
    const forbidden = [
      a.auth,
      await seed.bearer(customer.id, a.id, 'customer'),
      guest,
    ];
    for (const path of ['/tickets', `/tickets/${t.id}`]) {
      for (const auth of forbidden) {
        await http().get(path).set(auth).expect(403);
      }
      await http().get(path).expect(401);
    }
    await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [
      a.employee,
    ]);
    await http().get('/tickets').set(a.staff).expect(401);
    await http().get(`/tickets/${t.id}`).set(a.staff).expect(401);
  });
});
