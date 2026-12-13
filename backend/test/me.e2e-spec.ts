import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('GET /me (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  const me = (auth: Record<string, string> = {}) =>
    request(context.app.getHttpServer()).get('/me').set(auth);

  async function tenant(name: string) {
    const company = await seed.company();
    await seed.sql('UPDATE companies SET name=$2 WHERE id=$1', [
      company.id,
      name,
    ]);
    const employeeId = await seed.user(company.id);
    const [{ id: customerId }] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name) VALUES ($1,$2,'C') RETURNING id`,
      [company.id, `c-${company.id}@x.com`],
    );
    const ticket = await seed.ticket(company.id, employeeId);
    const emailOf = async (table: string, id: string) =>
      (await seed.sql(`SELECT email FROM ${table} WHERE id=$1`, [id]))[0].email;
    return {
      ...company,
      name,
      employeeId,
      customerId: customerId as string,
      ticketId: ticket.id,
      founderEmail: await emailOf('users', company.founderId),
      employeeEmail: await emailOf('users', employeeId),
      customerEmail: await emailOf('customers', customerId),
      employee: await seed.bearer(employeeId, company.id),
      customer: await seed.bearer(customerId, company.id, 'customer'),
      guest: await seed.sign({
        sub: ticket.id,
        companyId: company.id,
        type: 'guest',
        ticketId: ticket.id,
      }),
    };
  }

  it('her kimlik kendi şirketinin bilgisini yalnızca izinli alanlarla alır', async () => {
    for (const t of [await tenant('Birinci'), await tenant('İkinci')]) {
      const company = { companyId: t.id, companyName: t.name };
      // toEqual: fazladan (hassas) alan da hatadır.
      expect((await me(t.auth).expect(200)).body).toEqual({
        ...company,
        type: 'STAFF',
        userId: t.founderId,
        role: 'FOUNDER',
        email: t.founderEmail,
        fullName: 'U',
      });
      expect((await me(t.employee).expect(200)).body).toEqual({
        ...company,
        type: 'STAFF',
        userId: t.employeeId,
        role: 'EMPLOYEE',
        email: t.employeeEmail,
        fullName: 'U',
      });
      expect((await me(t.customer).expect(200)).body).toEqual({
        ...company,
        type: 'CUSTOMER',
        customerId: t.customerId,
        email: t.customerEmail,
        fullName: 'C',
      });
      expect((await me(t.guest).expect(200)).body).toEqual({
        ...company,
        type: 'GUEST',
        ticketId: t.ticketId,
      });
    }
  });

  it('istemcinin verdiği kimlikler yok sayılır', async () => {
    const a = await tenant('A');
    const b = await tenant('B');

    const res = await me({
      ...a.employee,
      'x-company-id': b.id,
      'x-user-id': b.founderId,
    })
      .query({ companyId: b.id, userId: b.founderId, ticketId: b.ticketId })
      .expect(200);

    expect(res.body).toMatchObject({ companyId: a.id, userId: a.employeeId });
  });

  it('başka şirkete işaret eden token 401 alır', async () => {
    const a = await tenant('A');
    const b = await tenant('B');
    for (const auth of [
      await seed.bearer(a.employeeId, b.id),
      await seed.bearer(a.customerId, b.id, 'customer'),
      await seed.sign({
        sub: a.ticketId,
        companyId: b.id,
        type: 'guest',
        ticketId: a.ticketId,
      }),
    ]) {
      await me(auth).expect(401);
    }
  });

  it('eksik, bozuk, sahte veya süresi dolmuş token 401 alır', async () => {
    const t = await tenant('A');
    const payload = { sub: t.founderId, companyId: t.id, type: 'staff' };
    const forged = await new JwtService({ secret: 'x'.repeat(40) }).signAsync(
      payload,
    );
    const expired = await context.app
      .get(JwtService, { strict: false })
      .signAsync(payload, { expiresIn: -10 });

    await me().expect(401);
    for (const token of ['bozuk', forged, expired]) {
      await me({ Authorization: `Bearer ${token}` }).expect(401);
    }
  });

  it('pasif kullanıcı, müşteri ve şirket reddedilir', async () => {
    const t = await tenant('A');
    await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [
      t.employeeId,
    ]);
    await seed.sql('UPDATE customers SET is_active=false WHERE id=$1', [
      t.customerId,
    ]);
    await me(t.employee).expect(401);
    await me(t.customer).expect(401);
    await me(t.auth).expect(200);

    await seed.sql('UPDATE companies SET is_active=false WHERE id=$1', [t.id]);
    await me(t.auth).expect(401);
    await me(t.guest).expect(401);
  });
});
