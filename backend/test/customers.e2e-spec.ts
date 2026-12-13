import request from 'supertest';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Customers ve engelleme (e2e)', () => {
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
  const create = async (auth: { Authorization: string }, email: string) =>
    (
      await http()
        .post('/customers')
        .set(auth)
        .send({ email, fullName: 'C' })
        .expect(201)
    ).body;

  it('Founder ve Employee oluşturur; müşteri onaylı başlar', async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    const auth = await seed.bearer(employee, a.id);
    const byFounder = await create(a.auth, ' Can@X.com ');
    const byEmployee = await create(auth, 'ece@x.com');
    expect(byFounder).toMatchObject({
      email: 'can@x.com',
      approvedById: a.founderId,
      isBlocked: false,
      emailVerifiedAt: null,
    });
    expect(byEmployee.approvedById).toBe(employee);
    await http()
      .post('/customers')
      .set(a.auth)
      .send({ email: 'CAN@x.com', fullName: 'C' })
      .expect(409);
    const list = await http().get('/customers').set(auth).expect(200);
    expect(list.body.meta.total).toBe(2);
  });

  it('onay kaldırılır ve yeniden verilir', async () => {
    const a = await seed.company();
    const { id } = await create(a.auth, 'o@x.com');
    await http().delete(`/customers/${id}/approval`).set(a.auth).expect(204);
    let res = await http().get(`/customers/${id}`).set(a.auth).expect(200);
    expect(res.body).toMatchObject({ approvedAt: null, approvedById: null });
    res = await http()
      .post(`/customers/${id}/approval`)
      .set(a.auth)
      .expect(200);
    expect(res.body.approvedById).toBe(a.founderId);
  });

  it('güncelleme adresi doğrulanana kadar değiştirmez, çakışmada 409', async () => {
    const a = await seed.company();
    const { id } = await create(a.auth, 'g@x.com');
    await create(a.auth, 'dolu@x.com');
    await seed.sql('UPDATE customers SET email_verified_at=now() WHERE id=$1', [
      id,
    ]);
    let res = await http()
      .patch(`/customers/${id}`)
      .set(a.auth)
      .send({ fullName: 'Yeni' })
      .expect(200);
    expect(res.body.emailVerifiedAt).not.toBeNull();
    res = await http()
      .patch(`/customers/${id}`)
      .set(a.auth)
      .send({ email: 'g2@x.com' })
      .expect(200);
    expect(res.body).toMatchObject({
      email: 'g@x.com',
      pendingEmail: 'g2@x.com',
    });
    expect(res.body.emailVerifiedAt).not.toBeNull();
    await http()
      .patch(`/customers/${id}`)
      .set(a.auth)
      .send({ email: 'dolu@x.com' })
      .expect(409);
  });

  it('engelleme ticketı kapatmaz, idempotenttir ve adres değişimini önler', async () => {
    const a = await seed.company();
    const t = await seed.ticket(a.id, null);
    const { id } = await create(a.auth, t.email);
    for (let i = 0; i < 2; i++) {
      const res = await http()
        .post(`/customers/${id}/block`)
        .set(a.auth)
        .expect(200);
      expect(res.body.isBlocked).toBe(true);
    }
    const [ticket] = await seed.sql('SELECT status FROM tickets WHERE id=$1', [
      t.id,
    ]);
    expect(ticket.status).toBe('OPEN');
    const list = await http().get('/blocked-emails').set(a.auth).expect(200);
    expect(list.body.meta.total).toBe(1);
    await http()
      .patch(`/customers/${id}`)
      .set(a.auth)
      .send({ email: 'kacis@x.com' })
      .expect(409);
    await http().delete(`/customers/${id}/block`).set(a.auth).expect(204);
    const res = await http().get(`/customers/${id}`).set(a.auth).expect(200);
    expect(res.body.isBlocked).toBe(false);
  });

  it('misafir adresi engellenir; engel yalnızca o şirkettedir', async () => {
    const a = await seed.company();
    const b = await seed.company();
    const block = await http()
      .post('/blocked-emails')
      .set(a.auth)
      .send({ email: ' Misafir@X.com ' })
      .expect(201);
    expect(block.body.email).toBe('misafir@x.com');
    expect((await create(b.auth, 'misafir@x.com')).isBlocked).toBe(false);
    await http()
      .delete(`/blocked-emails/${block.body.id}`)
      .set(b.auth)
      .expect(404);
    const other = await http().get('/blocked-emails').set(b.auth).expect(200);
    expect(other.body.meta.total).toBe(0);
    await http()
      .delete(`/blocked-emails/${block.body.id}`)
      .set(a.auth)
      .expect(204);
  });

  it('başka şirketin müşterisine hiçbir işlem yapılamaz', async () => {
    const a = await seed.company();
    const b = await seed.company();
    const { id } = await create(b.auth, 'b@x.com');
    const calls = [
      http().get(`/customers/${id}`),
      http().patch(`/customers/${id}`).send({ fullName: 'x' }),
      http().post(`/customers/${id}/approval`),
      http().delete(`/customers/${id}/approval`),
      http().post(`/customers/${id}/block`),
      http().delete(`/customers/${id}/block`),
    ];
    for (const call of calls) await call.set(a.auth).expect(404);
    const list = await http().get('/customers').set(a.auth).expect(200);
    expect(list.body.data).toEqual([]);
  });

  it('kimliksiz 401, müşteri kimliği 403', async () => {
    const a = await seed.company();
    const { id } = await create(a.auth, 'm@x.com');
    const auth = await seed.bearer(id, a.id, 'customer');
    await http().get('/customers').expect(401);
    await http().get('/customers').set(auth).expect(403);
    await http().get('/blocked-emails').set(auth).expect(403);
    await http().get('/users').set(auth).expect(403);
  });
});
