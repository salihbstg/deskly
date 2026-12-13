import request from 'supertest';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Company yazma yetkisi yarışı (e2e)', () => {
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
  const row = async (id: string) =>
    (await seed.sql('SELECT * FROM companies WHERE id=$1', [id]))[0];
  const setup = async () => {
    const a = await seed.company();
    const actor = await seed.user(a.id, 'FOUNDER');
    return { a, actor, auth: await seed.bearer(actor, a.id) };
  };
  const patch = (id: string) =>
    http()
      .patch(`/companies/${id}`)
      .send({ name: 'Yeni', customerAccessMode: 'OPEN' });

  describe.each(['rol düşürme', 'pasifleştirme'])(
    'bekleyen isteğin sahibine %s',
    (revocation) => {
      it.each(['PATCH', 'DELETE'])(
        '%s 403 alır ve şirket değişmez',
        async (method) => {
          const { a, actor, auth } = await setup();
          const before = await row(a.id);
          const statuses = await queued(context, a.id, [
            () =>
              (revocation === 'rol düşürme'
                ? http()
                    .patch(`/users/${actor}/role`)
                    .send({ role: 'EMPLOYEE' })
                : http().delete(`/users/${actor}`)
              ).set(a.auth),
            () =>
              (method === 'PATCH'
                ? patch(a.id)
                : http().delete(`/companies/${a.id}`)
              ).set(auth),
          ]);
          expect(statuses).toEqual([
            revocation === 'rol düşürme' ? 200 : 204,
            403,
          ]);
          expect(await row(a.id)).toEqual(before);
        },
      );
    },
  );

  it('aktif Founder PATCH ve DELETE yapabilir', async () => {
    const { a, auth } = await setup();
    await patch(a.id).set(auth).expect(200);
    expect(await row(a.id)).toMatchObject({
      name: 'Yeni',
      customer_access_mode: 'OPEN',
      is_active: true,
    });
    await http().delete(`/companies/${a.id}`).set(auth).expect(204);
    expect(await row(a.id)).toMatchObject({ name: 'Yeni', is_active: false });
  });

  it('şirket ve kullanıcı yazmaları aynı kilitte deadlock olmadan sıralanır', async () => {
    const { a, actor, auth } = await setup();
    const statuses = await queued(context, a.id, [
      () => patch(a.id).set(auth),
      () =>
        http()
          .post('/users')
          .set(auth)
          .send({ email: 'sira@x.com', fullName: 'S' }),
      () => http().delete(`/users/${actor}`).set(a.auth),
      () => http().delete(`/companies/${a.id}`).set(a.auth),
    ]);
    expect(statuses).toEqual([200, 201, 204, 204]);
    const [{ count }] = await seed.sql(
      `SELECT count(*)::int count FROM users
       WHERE company_id=$1 AND role='FOUNDER' AND is_active`,
      [a.id],
    );
    expect(count).toBe(1);
  });
});
