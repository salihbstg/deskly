import request from 'supertest';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('GET /public/companies/:companyId (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  const get = (companyId: string) =>
    request(context.app.getHttpServer()).get(`/public/companies/${companyId}`);

  it('JWT olmadan yalnızca id, ad ve erişim modunu döndürür', async () => {
    const { id } = await seed.company();
    const res = await get(id).expect(200);
    expect(res.body).toEqual({
      id,
      name: 'c',
      customerAccessMode: 'RESTRICTED',
    });

    await seed.sql(
      `UPDATE companies SET customer_access_mode='OPEN', name='Acme' WHERE id=$1`,
      [id],
    );
    // Sorgu parametreleri alan veya şirket seçemez.
    const other = await seed.company();
    const changed = await get(id.toUpperCase())
      .query({ companyId: other.id, select: 'autoCloseHours' })
      .expect(200);
    expect(changed.body).toEqual({
      id,
      name: 'Acme',
      customerAccessMode: 'OPEN',
    });
  });

  it('olmayan veya pasif şirket 404, geçersiz UUID 400 döner', async () => {
    const { id } = await seed.company();
    await seed.sql('UPDATE companies SET is_active=false WHERE id=$1', [id]);
    for (const target of [id, '00000000-0000-4000-8000-000000000000']) {
      const res = await get(target).expect(404);
      expect(res.body).toMatchObject({
        code: 'RESOURCE_NOT_FOUND',
        message: 'Şirket bulunamadı.',
      });
    }
    await get('abc').expect(400);
  });
});
