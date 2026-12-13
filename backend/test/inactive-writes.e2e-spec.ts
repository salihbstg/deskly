import request from 'supertest';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Auth = { Authorization: string };

describe('Pasif şirket ve personel yazamaz (e2e)', () => {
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
  const company = async (id: string) =>
    (await seed.sql('SELECT * FROM companies WHERE id=$1', [id]))[0];
  const data = async (companyId: string) => [
    await seed.sql('SELECT * FROM customers WHERE company_id=$1 ORDER BY id', [
      companyId,
    ]),
    await seed.sql(
      'SELECT * FROM blocked_emails WHERE company_id=$1 ORDER BY id',
      [companyId],
    ),
  ];

  /** Her işlemin gerçekten değişiklik yapacağı bir başlangıç durumu kurar. */
  const prepare = async (role = 'EMPLOYEE') => {
    const a = await seed.company();
    const actor = await seed.user(a.id, role);
    const add = async (email: string) =>
      (
        await http()
          .post('/customers')
          .set(a.auth)
          .send({ email, fullName: 'C' })
          .expect(201)
      ).body.id as string;
    const plain = await add('plain@x.com');
    const unapproved = await add('unapproved@x.com');
    await http()
      .delete(`/customers/${unapproved}/approval`)
      .set(a.auth)
      .expect(204);
    const blocked = await add('blocked@x.com');
    await http().post(`/customers/${blocked}/block`).set(a.auth).expect(200);
    const guest = await http()
      .post('/blocked-emails')
      .set(a.auth)
      .send({ email: 'guest@x.com' })
      .expect(201);
    const operations: Record<string, (auth: Auth) => request.Test> = {
      'müşteri oluşturma': (auth) =>
        http()
          .post('/customers')
          .set(auth)
          .send({ email: 'yeni@x.com', fullName: 'Y' }),
      'müşteri güncelleme': (auth) =>
        http().patch(`/customers/${plain}`).set(auth).send({ fullName: 'Y' }),
      'müşteri onaylama': (auth) =>
        http().post(`/customers/${unapproved}/approval`).set(auth),
      'onay kaldırma': (auth) =>
        http().delete(`/customers/${plain}/approval`).set(auth),
      'müşteri engelleme': (auth) =>
        http().post(`/customers/${plain}/block`).set(auth),
      'engel kaldırma': (auth) =>
        http().delete(`/customers/${blocked}/block`).set(auth),
      'BlockedEmail oluşturma': (auth) =>
        http().post('/blocked-emails').set(auth).send({ email: 'spam@x.com' }),
      'BlockedEmail silme': (auth) =>
        http().delete(`/blocked-emails/${guest.body.id}`).set(auth),
    };
    return { a, actor, auth: await seed.bearer(actor, a.id), operations };
  };

  const OPERATIONS = [
    'müşteri oluşturma',
    'müşteri güncelleme',
    'müşteri onaylama',
    'onay kaldırma',
    'müşteri engelleme',
    'engel kaldırma',
    'BlockedEmail oluşturma',
    'BlockedEmail silme',
  ];

  describe.each(['EMPLOYEE', 'FOUNDER'])('bekleyen %s isteği', (role) => {
    it.each(OPERATIONS)(
      '%s: personel pasifleşirse 403, veri değişmez',
      async (operation) => {
        const { a, actor, auth, operations } = await prepare(role);
        const before = await data(a.id);
        const statuses = await queued(context, a.id, [
          () => http().delete(`/users/${actor}`).set(a.auth),
          () => operations[operation](auth),
        ]);
        expect(statuses).toEqual([204, 403]);
        expect(await data(a.id)).toEqual(before);
      },
    );
  });

  it.each(OPERATIONS)(
    '%s: pasif personelin yeni isteği 401, veri değişmez',
    async (operation) => {
      const { a, actor, auth, operations } = await prepare();
      await http().delete(`/users/${actor}`).set(a.auth).expect(204);
      const before = await data(a.id);
      await operations[operation](auth).expect(401);
      expect(await data(a.id)).toEqual(before);
    },
  );

  it.each(OPERATIONS)(
    '%s: aktif personel yapabilir ve veri değişir',
    async (operation) => {
      const { a, auth, operations } = await prepare();
      const before = await data(a.id);
      const res = await operations[operation](auth);
      expect(res.status).toBeLessThan(300);
      expect(await data(a.id)).not.toEqual(before);
    },
  );

  it.each(OPERATIONS)(
    '%s: şirket pasifleşirse bekleyen istek 409, veri değişmez',
    async (operation) => {
      const { a, auth, operations } = await prepare();
      const before = await data(a.id);
      const statuses = await queued(context, a.id, [
        () => http().delete(`/companies/${a.id}`).set(a.auth),
        () => operations[operation](auth),
      ]);
      expect(statuses).toEqual([204, 409]);
      expect(await data(a.id)).toEqual(before);
    },
  );

  describe('Company', () => {
    const founders = async () => {
      const a = await seed.company();
      const other = await seed.user(a.id, 'FOUNDER');
      return { a, auth: await seed.bearer(other, a.id) };
    };
    const send = (method: string, id: string) =>
      method === 'PATCH'
        ? http()
            .patch(`/companies/${id}`)
            .send({ name: 'Yeni', customerAccessMode: 'OPEN' })
        : http().delete(`/companies/${id}`);

    it.each(['PATCH', 'DELETE'])(
      'pasifleştirme sırasında bekleyen %s 409 alır',
      async (method) => {
        const { a, auth } = await founders();
        const before = await company(a.id);
        const statuses = await queued(context, a.id, [
          () => send('DELETE', a.id).set(a.auth),
          () => send(method, a.id).set(auth),
        ]);
        expect(statuses).toEqual([204, 409]);
        expect(await company(a.id)).toEqual({
          ...before,
          is_active: false,
          updated_at: expect.any(Date),
        });
      },
    );

    it.each(['PATCH', 'DELETE'])(
      'pasif şirkete yeni %s 401 alır',
      async (method) => {
        const { a, auth } = await founders();
        await send('DELETE', a.id).set(a.auth).expect(204);
        const before = await company(a.id);
        await send(method, a.id).set(auth).expect(401);
        expect(await company(a.id)).toEqual(before);
      },
    );
  });
});
