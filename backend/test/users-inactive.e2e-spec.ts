import request from 'supertest';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Auth = { Authorization: string };

describe('Pasif şirkette kullanıcı yazmaları (e2e)', () => {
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

  /** Her işlemin kullanıcı veya atama verisini değiştireceği bir durum kurar. */
  const prepare = async () => {
    const a = await seed.company();
    const other = await seed.user(a.id, 'FOUNDER');
    const employee = await seed.user(a.id);
    const passive = await seed.user(a.id);
    await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [passive]);
    await seed.ticket(a.id, employee);
    await seed.ticket(a.id, null);
    const operations: Record<string, (auth: Auth) => request.Test> = {
      oluşturma: (auth) =>
        http()
          .post('/users')
          .set(auth)
          .send({ email: 'yeni@x.com', fullName: 'Y' }),
      güncelleme: (auth) =>
        http().patch(`/users/${employee}`).set(auth).send({ fullName: 'Y' }),
      'rol değiştirme': (auth) =>
        http()
          .patch(`/users/${employee}/role`)
          .set(auth)
          .send({ role: 'FOUNDER' }),
      pasifleştirme: (auth) => http().delete(`/users/${employee}`).set(auth),
      etkinleştirme: (auth) =>
        http().post(`/users/${passive}/activate`).set(auth),
    };
    return { a, auth: await seed.bearer(other, a.id), operations };
  };

  const data = async (companyId: string) => {
    const rows: unknown[] = [];
    for (const table of ['users', 'tickets', 'ticket_assignment_history']) {
      rows.push(
        await seed.sql(
          `SELECT * FROM ${table} WHERE company_id=$1 ORDER BY id`,
          [companyId],
        ),
      );
    }
    return rows;
  };

  describe.each([
    'oluşturma',
    'güncelleme',
    'rol değiştirme',
    'pasifleştirme',
    'etkinleştirme',
  ])('%s', (operation) => {
    it('şirket pasifleşirken bekleyen istek 409 alır', async () => {
      const { a, auth, operations } = await prepare();
      const before = await data(a.id);
      const statuses = await queued(context, a.id, [
        () => http().delete(`/companies/${a.id}`).set(a.auth),
        () => operations[operation](auth),
      ]);
      expect(statuses).toEqual([204, 409]);
      expect(await data(a.id)).toEqual(before);
    });

    it('pasif şirkette yeni istek 401 alır', async () => {
      const { a, auth, operations } = await prepare();
      await http().delete(`/companies/${a.id}`).set(a.auth).expect(204);
      const before = await data(a.id);
      await operations[operation](auth).expect(401);
      expect(await data(a.id)).toEqual(before);
    });

    it('aktif şirkette Founder yapabilir', async () => {
      const { a, auth, operations } = await prepare();
      const before = await data(a.id);
      const res = await operations[operation](auth);
      expect(res.status).toBeLessThan(300);
      expect(await data(a.id)).not.toEqual(before);
    });
  });
});
