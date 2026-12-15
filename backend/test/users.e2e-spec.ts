import request from 'supertest';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Users (e2e)', () => {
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
  const assignee = async (ticketId: string) =>
    (
      await seed.sql('SELECT assignee_id FROM tickets WHERE id=$1', [ticketId])
    )[0].assignee_id as string | null;
  const history = (ticketId: string) =>
    seed.sql(
      `SELECT previous_assignee_id p, new_assignee_id n, method, reason
       FROM ticket_assignment_history WHERE ticket_id=$1 ORDER BY created_at`,
      [ticketId],
    );

  it('oluşturur, listeler, günceller; e-posta normalize ve şirket içinde tekildir', async () => {
    const a = await seed.company();
    const b = await seed.company();
    const created = await http()
      .post('/users')
      .set(a.auth)
      .send({ email: ' Ali@X.com ', fullName: 'Ali', companyId: b.id })
      .expect(201);
    expect(created.body).toMatchObject({
      email: 'ali@x.com',
      role: 'EMPLOYEE',
      isActive: true,
    });
    const [row] = await seed.sql('SELECT company_id FROM users WHERE id=$1', [
      created.body.id,
    ]);
    expect(row.company_id).toBe(a.id);

    await http()
      .post('/users')
      .set(a.auth)
      .send({ email: 'ali@x.com', fullName: 'B' })
      .expect(409);
    // Aynı adres başka şirkette ve müşteri olarak kullanılabilir.
    await http()
      .post('/users')
      .set(b.auth)
      .send({ email: 'ali@x.com', fullName: 'Ali' })
      .expect(201);
    await http()
      .post('/customers')
      .set(a.auth)
      .send({ email: 'ali@x.com', fullName: 'Ali' })
      .expect(201);

    const list = await http().get('/users?limit=1').set(a.auth).expect(200);
    expect(list.body.meta).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    const updated = await http()
      .patch(`/users/${created.body.id}`)
      .set(a.auth)
      .send({ fullName: 'Veli', role: 'FOUNDER' })
      .expect(200);
    expect(updated.body).toMatchObject({ fullName: 'Veli', role: 'EMPLOYEE' });
  });

  it('hesaba bağlı üyeliğin e-postası değiştirilemez', async () => {
    const company = await seed.company();
    // Kurucunun token'ı hesabından türer; üyeliği zaten bağlıdır.
    const [account] = await seed.sql(
      'SELECT email, account_id AS id FROM users WHERE id=$1',
      [company.founderId],
    );
    const patch = (body: object) =>
      http().patch(`/users/${company.founderId}`).set(company.auth).send(body);

    await patch({ email: 'yeni@x.com' })
      .expect(409)
      .expect((res) => expect(res.body.code).toBe('EMAIL_LINKED_TO_ACCOUNT'));
    // Ad değişir; aynı adresin farklı yazımı değişiklik sayılmaz.
    await patch({
      fullName: 'Yeni Ad',
      email: account.email.toUpperCase(),
    }).expect(200);
    const [row] = await seed.sql(
      'SELECT email, full_name, account_id FROM users WHERE id=$1',
      [company.founderId],
    );
    expect(row).toEqual({
      email: account.email,
      full_name: 'Yeni Ad',
      account_id: account.id,
    });
    // Bağlantı bilgisi yanıtlarda görünmez.
    const res = await http()
      .get(`/users/${company.founderId}`)
      .set(company.auth);
    expect(res.body).not.toHaveProperty('accountId');
  });

  it('başka şirketin kullanıcısına hiçbir işlem yapılamaz', async () => {
    const a = await seed.company();
    const b = await seed.company();
    const target = await seed.user(b.id);
    const calls = [
      http().get(`/users/${target}`),
      http().patch(`/users/${target}`).send({ fullName: 'x' }),
      http().patch(`/users/${target}/role`).send({ role: 'FOUNDER' }),
      http().delete(`/users/${target}`),
      http().post(`/users/${target}/activate`),
    ];
    for (const call of calls) await call.set(a.auth).expect(404);
    const list = await http().get('/users').set(a.auth).expect(200);
    expect(list.body.meta.total).toBe(1);
  });

  it('yalnızca Founder erişebilir', async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    await http().get('/users').expect(401);
    await http()
      .get('/users')
      .set(await seed.bearer(employee, a.id))
      .expect(403);
    // Başka şirketin companyId'si ile imzalı kimlik kabul edilmez.
    const b = await seed.company();
    await http()
      .get('/users')
      .set(await seed.bearer(a.founderId, b.id))
      .expect(401);
  });

  it('pasifleştirilen ve Founder yapılan çalışanın ticketları devredilir', async () => {
    const a = await seed.company();
    const first = await seed.user(a.id);
    const second = await seed.user(a.id);
    const t = await seed.ticket(a.id, first);

    await http().delete(`/users/${first}`).set(a.auth).expect(204);
    expect(await assignee(t.id)).toBe(second);
    expect(await history(t.id)).toEqual([
      { p: first, n: second, method: 'AUTO', reason: 'ASSIGNEE_DEACTIVATED' },
    ]);
    await http()
      .get('/customers')
      .set(await seed.bearer(first, a.id))
      .expect(401);

    await http()
      .patch(`/users/${second}/role`)
      .set(a.auth)
      .send({ role: 'FOUNDER' })
      .expect(200);
    expect(await assignee(t.id)).toBeNull();

    await http().post(`/users/${first}/activate`).set(a.auth).expect(200);
    expect(await assignee(t.id)).toBe(first);
    expect((await history(t.id)).at(-1)).toMatchObject({
      p: null,
      reason: 'PENDING_BACKLOG',
    });
  });

  it('devir dönüşümlüdür ve yeni çalışan bekleyenleri alır', async () => {
    const a = await seed.company();
    const waiting = await seed.ticket(a.id, null);
    const added = await http()
      .post('/users')
      .set(a.auth)
      .send({ email: 'yeni@x.com', fullName: 'Y' })
      .expect(201);
    expect(await assignee(waiting.id)).toBe(added.body.id);

    const leaving = await seed.user(a.id);
    const other = await seed.user(a.id);
    const tickets = [];
    for (let i = 0; i < 4; i++) tickets.push(await seed.ticket(a.id, leaving));
    await http().delete(`/users/${leaving}`).set(a.auth).expect(204);
    const owners = await Promise.all(tickets.map((t) => assignee(t.id)));
    expect(owners.filter((o) => o === other)).toHaveLength(2);
    expect(owners.filter((o) => o === added.body.id)).toHaveLength(2);
  });

  it('devir başarısız olursa pasifleştirme de geri alınır', async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    const t = await seed.ticket(a.id, employee);
    await seed.sql(`CREATE FUNCTION test_fail() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'test'; END $$`);
    await seed.sql(`CREATE TRIGGER test_fail BEFORE INSERT ON
      ticket_assignment_history FOR EACH ROW EXECUTE FUNCTION test_fail()`);
    try {
      await http().delete(`/users/${employee}`).set(a.auth).expect(500);
    } finally {
      await seed.sql('DROP TRIGGER test_fail ON ticket_assignment_history');
      await seed.sql('DROP FUNCTION test_fail()');
    }
    const [user] = await seed.sql('SELECT is_active FROM users WHERE id=$1', [
      employee,
    ]);
    expect(user.is_active).toBe(true);
    expect(await assignee(t.id)).toBe(employee);
  });

  it('eşzamanlı işlemlerde en az bir aktif Founder kalır', async () => {
    const a = await seed.company();
    const second = await seed.user(a.id, 'FOUNDER');
    const secondAuth = await seed.bearer(second, a.id);
    const results = await Promise.all([
      http().delete(`/users/${second}`).set(a.auth),
      http().delete(`/users/${a.founderId}`).set(secondAuth),
    ]);
    const [{ count }] = await seed.sql(
      `SELECT count(*)::int count FROM users
       WHERE company_id=$1 AND role='FOUNDER' AND is_active`,
      [a.id],
    );
    expect(count).toBe(1);
    expect(results.filter((r) => r.status === 204)).toHaveLength(1);
  });

  it.each([
    ['pasifleştirme', 'pasifleştirme'],
    ['rol değiştirme', 'rol değiştirme'],
    ['pasifleştirme', 'rol değiştirme'],
  ])('kilitte çakışan %s + %s Founder bırakır', async (first, other) => {
    const a = await seed.company();
    const second = await seed.user(a.id, 'FOUNDER');
    const secondAuth = await seed.bearer(second, a.id);
    const remove = (
      kind: string,
      target: string,
      auth: { Authorization: string },
    ) =>
      (kind === 'pasifleştirme'
        ? http().delete(`/users/${target}`)
        : http().patch(`/users/${target}/role`).send({ role: 'EMPLOYEE' })
      )
        .set(auth)
        .then((r) => r.status);

    // Şirket satırını dışarıdan kilitle: iki istek de guard'ı geçip beklesin.
    const lock = context.db.createQueryRunner();
    await lock.startTransaction();
    await lock.query('SELECT 1 FROM companies WHERE id=$1 FOR UPDATE', [a.id]);
    let pending: Promise<number[]>;
    try {
      pending = Promise.all([
        remove(first, second, a.auth),
        remove(other, a.founderId, secondAuth),
      ]);
      await vi.waitFor(async () => {
        const [{ count }] = await seed.sql(
          `SELECT count(*)::int count FROM pg_stat_activity
           WHERE datname=current_database() AND wait_event_type='Lock'`,
        );
        expect(count).toBe(2);
      });
    } finally {
      await lock.commitTransaction();
      await lock.release();
    }
    const statuses = await pending;

    const success = first === 'pasifleştirme' ? 204 : 200;
    const otherSuccess = other === 'pasifleştirme' ? 204 : 200;
    expect([
      [success, 403],
      [403, otherSuccess],
    ]).toContainEqual(statuses);
    const [{ count }] = await seed.sql(
      `SELECT count(*)::int count FROM users
       WHERE company_id=$1 AND role='FOUNDER' AND is_active`,
      [a.id],
    );
    expect(count).toBe(1);
  });

  describe.each(['rol düşürme', 'pasifleştirme'])(
    'bekleyen isteğin sahibine %s',
    (revocation) => {
      it.each(['create', 'update', 'changeRole', 'deactivate', 'activate'])(
        '%s işlemi 403 alır ve hiçbir şey yazmaz',
        async (operation) => {
          const a = await seed.company();
          const actor = await seed.user(a.id, 'FOUNDER');
          const auth = await seed.bearer(actor, a.id);
          const target = await seed.user(a.id);
          if (operation === 'activate') {
            await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [
              target,
            ]);
          }
          const requests: Record<string, () => request.Test> = {
            create: () =>
              http()
                .post('/users')
                .send({ email: 'yaris@x.com', fullName: 'Y' }),
            update: () =>
              http().patch(`/users/${target}`).send({ fullName: 'Y' }),
            changeRole: () =>
              http().patch(`/users/${target}/role`).send({ role: 'FOUNDER' }),
            deactivate: () => http().delete(`/users/${target}`),
            activate: () => http().post(`/users/${target}/activate`),
          };
          const others = () =>
            seed.sql(
              `SELECT * FROM users WHERE company_id=$1 AND id<>$2 ORDER BY id`,
              [a.id, actor],
            );
          const before = await others();

          const statuses = await queued(context, a.id, [
            () =>
              (revocation === 'rol düşürme'
                ? http()
                    .patch(`/users/${actor}/role`)
                    .send({ role: 'EMPLOYEE' })
                : http().delete(`/users/${actor}`)
              ).set(a.auth),
            () => requests[operation]().set(auth),
          ]);

          expect(statuses).toEqual([
            revocation === 'rol düşürme' ? 200 : 204,
            403,
          ]);
          expect(await others()).toEqual(before);
        },
      );
    },
  );

  it('iki Founder aynı anda kendini pasifleştirirse biri 409 alır', async () => {
    const a = await seed.company();
    const second = await seed.user(a.id, 'FOUNDER');
    const secondAuth = await seed.bearer(second, a.id);
    const statuses = await queued(context, a.id, [
      () => http().delete(`/users/${a.founderId}`).set(a.auth),
      () => http().delete(`/users/${second}`).set(secondAuth),
    ]);
    expect(statuses).toEqual([204, 409]);
  });
});
