import { readdir } from 'node:fs/promises';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit.js';
import { VerificationPurpose } from '../src/email/enums/verification-purpose.enum.js';
import { TokenService } from '../src/email/services/token.service.js';
import { FileStorage } from '../src/storage/file-storage.js';
import { fakeCloud } from './utils/fake-cloudinary.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

const TXT = Buffer.from('metin');

describe('Misafir yüklemesi ve müşteri ilişkilendirme (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let sequence = 0;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(() => {
    context.app.get(RateLimitService, { strict: false })['windows'].clear();
  });
  afterEach(() => vi.restoreAllMocks());

  const http = () => request(context.app.getHttpServer());

  const company = async (mode = 'OPEN') => {
    const a = await seed.company();
    await seed.sql('UPDATE companies SET customer_access_mode=$2 WHERE id=$1', [
      a.id,
      mode,
    ]);
    const [{ id }] = await seed.sql(
      `INSERT INTO categories(company_id,name) VALUES ($1,'Genel') RETURNING id`,
      [a.id],
    );
    await seed.user(a.id);
    return { ...a, categoryId: id as string };
  };
  type Company = Awaited<ReturnType<typeof company>>;

  const customer = async (a: Company, email: string, active = true) => {
    const [{ id }] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name,email_verified_at,is_active)
       VALUES ($1,$2,'C',now(),$3) RETURNING id`,
      [a.id, email, active],
    );
    return {
      id: id as string,
      auth: await seed.bearer(id, a.id, 'customer'),
    };
  };
  const email = () => `m${++sequence}@x.com`;
  const token = async (a: Company, address = email()) =>
    (
      await context.app
        .get(TokenService, { strict: false })
        .issue(context.app.get(DataSource).manager, {
          companyId: a.id,
          email: address,
          purpose: VerificationPurpose.TICKET_CREATION,
          ticketId: null,
        })
    ).raw;

  const multipart = (
    a: Company,
    headers: Record<string, string> = {},
    fields: Record<string, string> = {},
  ) => {
    const req = http().post('/tickets').set(headers);
    const body = {
      categoryId: a.categoryId,
      subject: 'Konu',
      message: 'Mesaj',
      ...fields,
    };
    for (const [name, value] of Object.entries(body)) req.field(name, value);
    return req.attach('files', TXT, 'a.txt');
  };
  const header = (value: string) => ({ 'X-Verification-Token': value });
  /** Multer her dosya için hedef dizini depodan ister. */
  const diskWrites = () =>
    vi.spyOn(context.app.get(FileStorage, { strict: false }), 'tempDir', 'get');

  it('token doğrulanmadan diske dosya yazılmaz', async () => {
    const a = await company();
    const valid = await token(a);
    const spy = diskWrites();
    const uploads = fakeCloud.uploads.length;
    await multipart(a).expect(401);
    await multipart(a, header('x'.repeat(43))).expect(401);
    await multipart(a, header('kisa')).expect(401);
    // Token yalnızca gövdedeyse de yazılmaz.
    await multipart(a, {}, { verificationToken: valid }).expect(401);
    await multipart(a, { Authorization: 'Bearer bozuk' }).expect(401);
    expect(spy).not.toHaveBeenCalled();
    expect(fakeCloud.uploads).toHaveLength(uploads);
    expect(await readdir(context.tempDir)).toEqual([]);

    await multipart(a, header(valid)).expect(201);
    expect(spy).toHaveBeenCalled();
    // Token tek kullanımlıktır.
    spy.mockClear();
    await multipart(a, header(valid)).expect(401);
    expect(spy).not.toHaveBeenCalled();
  });

  it('müşteri oturumu ile misafir token akışı karışmaz', async () => {
    const a = await company();
    const c = await customer(a, email());
    await multipart(a, { ...c.auth, ...header(await token(a)) }).expect(400);
    await multipart(a, c.auth).expect(201);
  });

  it('reddedilecek istek depoya dosya göndermez', async () => {
    const a = await company();
    const address = email();
    await multipart(a, header(await token(a, address))).expect(201);
    const uploads = fakeCloud.uploads.length;
    await multipart(a, header(await token(a, address))).expect(409);
    await seed.sql('UPDATE categories SET is_active=false WHERE id=$1', [
      a.categoryId,
    ]);
    await multipart(a, header(await token(a))).expect(409);
    expect(fakeCloud.uploads).toHaveLength(uploads);
  });

  it('misafir ticket eşleşen aktif müşteriye bağlanır', async () => {
    const a = await company();
    const b = await company();
    const address = email();
    const mine = await customer(a, address);
    const other = await customer(b, address);
    const created = await http()
      .post('/tickets')
      .send({
        categoryId: a.categoryId,
        subject: 'Konu',
        message: 'Mesaj',
        verificationToken: await token(a, address.toUpperCase().toLowerCase()),
      })
      .expect(201);
    const [row] = await seed.sql(
      'SELECT customer_id FROM tickets WHERE id=$1',
      [created.body.id],
    );
    expect(row.customer_id).toBe(mine.id);
    await http()
      .get(`/my/tickets/${created.body.id}`)
      .set(mine.auth)
      .expect(200);
    await http()
      .get(`/my/tickets/${created.body.id}`)
      .set(other.auth)
      .expect(404);
  });

  it('eşleşme yoksa misafir kalır; pasif ve kapalı modlar reddedilir', async () => {
    const a = await company();
    const b = await company();
    const address = email();
    await customer(b, address);
    const create = async (c: Company, mail: string) =>
      http()
        .post('/tickets')
        .send({
          categoryId: c.categoryId,
          subject: 'Konu',
          message: 'Mesaj',
          verificationToken: await token(c, mail),
        });
    const created = await create(a, address);
    expect(created.status).toBe(201);
    const [row] = await seed.sql(
      'SELECT customer_id FROM tickets WHERE id=$1',
      [created.body.id],
    );
    expect(row.customer_id).toBeNull();

    const passive = email();
    await customer(a, passive, false);
    expect((await create(a, passive)).status).toBe(403);
    for (const mode of ['RESTRICTED', 'SITE_ACCOUNT']) {
      const closed = await company(mode);
      const known = email();
      await customer(closed, known);
      expect((await create(closed, known)).status).toBe(403);
    }
  });
});
