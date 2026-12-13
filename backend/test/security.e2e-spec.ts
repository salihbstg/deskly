import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Aşama 2 güvenlik kontrolleri (e2e)', () => {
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
  const id = '3f2b8a1e-5c4d-4e6f-9a7b-1c2d3e4f5a6b';
  type Method = 'get' | 'post' | 'patch' | 'delete';
  const userRoutes: [Method, string][] = [
    ['post', '/users'],
    ['get', '/users'],
    ['get', `/users/${id}`],
    ['patch', `/users/${id}`],
    ['patch', `/users/${id}/role`],
    ['delete', `/users/${id}`],
    ['post', `/users/${id}/activate`],
  ];
  const customerRoutes: [Method, string][] = [
    ['post', '/customers'],
    ['get', '/customers'],
    ['get', `/customers/${id}`],
    ['patch', `/customers/${id}`],
    ['post', `/customers/${id}/approval`],
    ['delete', `/customers/${id}/approval`],
    ['post', `/customers/${id}/block`],
    ['delete', `/customers/${id}/block`],
    ['post', '/blocked-emails'],
    ['get', '/blocked-emails'],
    ['delete', `/blocked-emails/${id}`],
  ];
  const expectAll = async (
    routes: [Method, string][],
    status: number,
    auth: Record<string, string> = {},
  ) => {
    for (const [method, path] of routes) {
      const res = await http()[method](path).set(auth);
      expect(`${method} ${path} ${res.status}`).toBe(
        `${method} ${path} ${status}`,
      );
    }
  };

  it('her korumalı route kimliksiz 401; yetkisiz rol 403', async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    const [customer] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name)
       VALUES ($1,'k@x.com','K') RETURNING id`,
      [a.id],
    );
    await expectAll([...userRoutes, ...customerRoutes], 401);
    await expectAll(userRoutes, 403, await seed.bearer(employee, a.id));
    await expectAll(
      [...userRoutes, ...customerRoutes],
      403,
      await seed.bearer(customer.id as string, a.id, 'customer'),
    );
  });

  it('sahte, süresi dolmuş, bozulmuş ve tipi uyuşmayan JWT 401', async () => {
    const a = await seed.company();
    const jwt = context.app.get(JwtService, { strict: false });
    const payload = { sub: a.founderId, companyId: a.id, type: 'staff' };
    const valid = await jwt.signAsync(payload);
    const [head, , signature] = valid.split('.');
    const body = Buffer.from(JSON.stringify({ ...payload, sub: id })).toString(
      'base64url',
    );
    const none = Buffer.from('{"alg":"none"}').toString('base64url');
    const tokens = [
      await new JwtService({ secret: 'x'.repeat(40) }).signAsync(payload),
      await jwt.signAsync(payload, { expiresIn: -10 }),
      `${head}.${body}.${signature}`,
      `${none}.${valid.split('.')[1]}.`,
      await jwt.signAsync({ ...payload, type: 'customer' }),
    ];
    for (const token of tokens) {
      await http()
        .get('/customers')
        .set({ Authorization: `Bearer ${token}` })
        .expect(401);
    }
    await http()
      .get('/customers')
      .set({ Authorization: `Bearer ${valid}` })
      .expect(200);
  });

  it('rol ve şirket durumu eski JWT için de veritabanından okunur', async () => {
    const a = await seed.company();
    await seed.user(a.id, 'FOUNDER');
    await seed.sql(`UPDATE users SET role='EMPLOYEE' WHERE id=$1`, [
      a.founderId,
    ]);
    await http().get('/users').set(a.auth).expect(403);
    await seed.sql('UPDATE companies SET is_active=false WHERE id=$1', [a.id]);
    await http().get('/customers').set(a.auth).expect(401);
  });

  it('approvedAt/approvedById sunucuda belirlenir', async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    for (const [userId, email] of [
      [a.founderId, 'f@x.com'],
      [employee, 'e@x.com'],
    ]) {
      const before = Date.now();
      const res = await http()
        .post('/customers')
        .set(await seed.bearer(userId, a.id))
        .send({
          email,
          fullName: 'C',
          approvedById: id,
          approvedAt: '2000-01-01T00:00:00Z',
        })
        .expect(201);
      const [row] = await seed.sql(
        'SELECT approved_at, approved_by_id FROM customers WHERE id=$1',
        [res.body.id],
      );
      expect(row.approved_by_id).toBe(userId);
      expect(Math.abs(row.approved_at.getTime() - before)).toBeLessThan(10_000);
    }
  });

  it('engel ekleme/kaldırma ticket ve geçmişini değiştirmez', async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    const assigned = await seed.ticket(a.id, employee);
    const waiting = await seed.ticket(a.id, null);
    const snapshot = async () => [
      await seed.sql('SELECT * FROM tickets WHERE company_id=$1 ORDER BY id', [
        a.id,
      ]),
      await seed.sql(
        'SELECT * FROM ticket_status_history WHERE company_id=$1 ORDER BY id',
        [a.id],
      ),
    ];
    const before = await snapshot();

    const customer = await http()
      .post('/customers')
      .set(a.auth)
      .send({ email: assigned.email, fullName: 'C' })
      .expect(201);
    const block = `/customers/${customer.body.id}/block`;
    await http().post(block).set(a.auth).expect(200);
    expect(await snapshot()).toEqual(before);
    await http().delete(block).set(a.auth).expect(204);
    expect(await snapshot()).toEqual(before);

    const guest = await http()
      .post('/blocked-emails')
      .set(a.auth)
      .send({ email: waiting.email })
      .expect(201);
    expect(await snapshot()).toEqual(before);
    await http()
      .delete(`/blocked-emails/${guest.body.id}`)
      .set(a.auth)
      .expect(204);
    expect(await snapshot()).toEqual(before);
  });
});
