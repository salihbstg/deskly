import request from 'supertest';
import { DataSource } from 'typeorm';
import { CategoryService } from '../src/category/services/category.service.js';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Auth = { Authorization: string };

describe('Categories (e2e)', () => {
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
  const create = async (auth: Auth, name: string) =>
    (await http().post('/categories').set(auth).send({ name }).expect(201))
      .body;
  const rows = (companyId: string) =>
    seed.sql('SELECT * FROM categories WHERE company_id=$1 ORDER BY id', [
      companyId,
    ]);
  const usable = (companyId: string, id: string) =>
    context.app
      .get(DataSource)
      .transaction((manager) =>
        context.app
          .get(CategoryService, { strict: false })
          .assertUsable(manager, companyId, id),
      );

  it('Founder oluşturur, günceller ve pasifleştirir', async () => {
    const a = await seed.company();
    const created = await create(a.auth, '  Fatura ');
    expect(created).toMatchObject({ name: 'Fatura', isActive: true });
    const updated = await http()
      .patch(`/categories/${created.id}`)
      .set(a.auth)
      .send({ name: 'Ödeme', isActive: false, companyId: created.id })
      .expect(200);
    expect(updated.body).toMatchObject({ name: 'Ödeme', isActive: true });
    await http().delete(`/categories/${created.id}`).set(a.auth).expect(204);
    await http().delete(`/categories/${created.id}`).set(a.auth).expect(204);
    expect(await rows(a.id)).toMatchObject([
      { name: 'Ödeme', is_active: false, company_id: a.id },
    ]);
    const list = await http().get('/categories').set(a.auth).expect(200);
    expect(list.body.data).toMatchObject([{ isActive: false }]);
  });

  it('ad şirket içinde büyük/küçük harf duyarsız tekildir', async () => {
    const a = await seed.company();
    const b = await seed.company();
    await create(a.auth, 'Fatura');
    const other = await create(a.auth, 'Teknik');
    await create(b.auth, 'Fatura');
    await http()
      .post('/categories')
      .set(a.auth)
      .send({ name: 'FATURA ' })
      .expect(409);
    await http()
      .patch(`/categories/${other.id}`)
      .set(a.auth)
      .send({ name: 'fatura' })
      .expect(409);
    await http()
      .post('/categories')
      .set(a.auth)
      .send({ name: ' ' })
      .expect(400);
    expect(await rows(a.id)).toHaveLength(2);
  });

  it('başka şirketin kategorisi görünmez ve değiştirilemez', async () => {
    const a = await seed.company();
    const b = await seed.company();
    const { id } = await create(b.auth, 'Gizli');
    const before = await rows(b.id);
    await http()
      .patch(`/categories/${id}`)
      .set(a.auth)
      .send({ name: 'x' })
      .expect(404);
    await http().delete(`/categories/${id}`).set(a.auth).expect(404);
    const list = await http().get('/categories').set(a.auth).expect(200);
    expect(list.body.meta.total).toBe(0);
    await expect(usable(a.id, id)).rejects.toThrow('Kategori bulunamadı.');
    expect(await rows(b.id)).toEqual(before);
  });

  it('Employee yalnızca listeler; Customer ve kimliksiz erişemez', async () => {
    const a = await seed.company();
    const { id } = await create(a.auth, 'Fatura');
    const employee = await seed.bearer(await seed.user(a.id), a.id);
    const [customer] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name)
       VALUES ($1,'k@x.com','K') RETURNING id`,
      [a.id],
    );
    const asCustomer = await seed.bearer(customer.id, a.id, 'customer');
    const before = await rows(a.id);
    const writes = (auth: Record<string, string>) => [
      http().post('/categories').set(auth).send({ name: 'y' }),
      http().patch(`/categories/${id}`).set(auth).send({ name: 'y' }),
      http().delete(`/categories/${id}`).set(auth),
    ];
    const list = await http().get('/categories').set(employee).expect(200);
    expect(list.body.data).toMatchObject([{ id, name: 'Fatura' }]);
    for (const call of writes(employee)) await call.expect(403);
    for (const call of writes(asCustomer)) await call.expect(403);
    await http().get('/categories').set(asCustomer).expect(403);
    for (const call of writes({})) await call.expect(401);
    await http().get('/categories').expect(401);
    expect(await rows(a.id)).toEqual(before);
  });

  describe('GET /public/companies/:companyId/categories', () => {
    const list = (companyId: string) =>
      http().get(`/public/companies/${companyId}/categories`);

    it('JWT olmadan yalnızca aktifleri id ve name ile alfabetik döndürür', async () => {
      const a = await seed.company();
      const b = await seed.company();
      const teknik = await create(a.auth, 'Teknik');
      const fatura = await create(a.auth, 'Fatura');
      const passive = await create(a.auth, 'Eski');
      const kargo = await create(a.auth, 'kargo');
      await create(b.auth, 'Gizli');
      await http().delete(`/categories/${passive.id}`).set(a.auth).expect(204);

      const res = await list(a.id).expect(200);
      expect(res.body).toEqual(
        [fatura, kargo, teknik].map(({ id, name }) => ({ id, name })),
      );
      // Sorgu parametresiyle başka şirket seçilemez.
      const injected = await list(a.id)
        .query({ companyId: b.id, isActive: false })
        .expect(200);
      expect(injected.body).toEqual(res.body);

      // Personel listesi değişmedi: pasifler dahil, sayfalı.
      const staff = await http().get('/categories').set(a.auth).expect(200);
      expect(staff.body.meta.total).toBe(4);
      await http().get('/categories').expect(401);
    });

    it('SITE_ACCOUNT engel değildir; kategorisiz şirket boş liste alır', async () => {
      const a = await seed.company();
      await seed.sql(
        `UPDATE companies SET customer_access_mode='SITE_ACCOUNT' WHERE id=$1`,
        [a.id],
      );
      expect((await list(a.id).expect(200)).body).toEqual([]);
      await create(a.auth, 'Fatura');
      expect((await list(a.id).expect(200)).body).toHaveLength(1);
    });

    it('pasif ve olmayan şirket 404, bozuk kimlik 400', async () => {
      const a = await seed.company();
      await create(a.auth, 'Fatura');
      await http().delete(`/companies/${a.id}`).set(a.auth).expect(204);
      const passive = await list(a.id).expect(404);
      const unknown = await list('3f2b8a1e-5c4d-4e6f-9a7b-1c2d3e4f5a6b').expect(
        404,
      );
      expect(passive.body.message).toBe(unknown.body.message);
      await list('bozuk').expect(400);
    });
  });

  // Ticket oluşturma endpoint'i henüz yok; onun kullanacağı kontrol sınanıyor.
  it('assertUsable pasif kategoriyi reddeder', async () => {
    const a = await seed.company();
    const { id } = await create(a.auth, 'Fatura');
    await expect(usable(a.id, id)).resolves.toBeUndefined();
    await http().delete(`/categories/${id}`).set(a.auth).expect(204);
    await expect(usable(a.id, id)).rejects.toThrow('Kategori pasif.');
  });

  describe.each(['create', 'update', 'deactivate'])(
    'bekleyen %s isteği',
    (operation) => {
      const prepare = async () => {
        const a = await seed.company();
        const actor = await seed.user(a.id, 'FOUNDER');
        const auth = await seed.bearer(actor, a.id);
        const { id } = await create(a.auth, 'Fatura');
        const send = () =>
          ({
            create: () =>
              http().post('/categories').set(auth).send({ name: 'Yeni' }),
            update: () =>
              http()
                .patch(`/categories/${id}`)
                .set(auth)
                .send({ name: 'Yeni' }),
            deactivate: () => http().delete(`/categories/${id}`).set(auth),
          })[operation]!();
        return { a, actor, send };
      };

      it('Founder rolü düşerse 403 alır', async () => {
        const { a, actor, send } = await prepare();
        const before = await rows(a.id);
        const statuses = await queued(context, a.id, [
          () =>
            http()
              .patch(`/users/${actor}/role`)
              .set(a.auth)
              .send({ role: 'EMPLOYEE' }),
          send,
        ]);
        expect(statuses).toEqual([200, 403]);
        expect(await rows(a.id)).toEqual(before);
      });

      it('şirket pasifleşirse 409 alır', async () => {
        const { a, send } = await prepare();
        const before = await rows(a.id);
        const statuses = await queued(context, a.id, [
          () => http().delete(`/companies/${a.id}`).set(a.auth),
          send,
        ]);
        expect(statuses).toEqual([204, 409]);
        expect(await rows(a.id)).toEqual(before);
      });
    },
  );
});
