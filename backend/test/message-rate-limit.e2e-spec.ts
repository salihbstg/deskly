import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import request from 'supertest';
import { RateLimitService } from '../src/common/rate-limit.js';
import { CloudinaryStorage } from '../src/storage/cloudinary-storage.js';
import { fakeCloud } from './utils/fake-cloudinary.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Auth = Record<string, string>;

const ORIGIN = 'https://app.example.com';
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]),
  Buffer.from('IHDR'),
  Buffer.alloc(17),
]);

describe('Mesaj rate limit (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  /** Sabit saat: pencereler ve Retry-After belirlenimci olur. */
  let clock: number;
  const advance = (seconds: number) => (clock += seconds * 1000);

  beforeAll(async () => {
    context = await createTestApp([], { CORS_ORIGINS: ORIGIN });
    seed = seeder(context);
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(() => {
    clock = Date.now();
    vi.spyOn(Date, 'now').mockImplementation(() => clock);
  });

  afterEach(() => vi.restoreAllMocks());

  const http = () => request(context.app.getHttpServer());

  /** Atanmış bir ticket; müşteri hesabı ve misafir oturumu ile. */
  const setup = async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    const t = await seed.ticket(a.id, employee);
    const [{ id: customerId }] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name,email_verified_at)
       VALUES ($1,$2,'C',now()) RETURNING id`,
      [a.id, t.email],
    );
    await seed.sql('UPDATE tickets SET customer_id=$2 WHERE id=$1', [
      t.id,
      customerId,
    ]);
    const guestSession = () =>
      seed.sign({
        sub: t.id,
        ticketId: t.id,
        companyId: a.id,
        type: 'guest',
      });
    return {
      a,
      t,
      employee,
      customerId: customerId as string,
      staff: await seed.bearer(employee, a.id),
      customer: await seed.bearer(customerId, a.id, 'customer'),
      guest: await guestSession(),
      guestSession,
    };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;

  const staffUrl = (id: string) => `/tickets/${id}/messages`;
  const myUrl = (id: string) => `/my/tickets/${id}/messages`;
  const post = (url: string, auth: Auth, content = 'mesaj') =>
    http().post(url).set(auth).send({ content });
  const staffPost = (s: Setup, auth: Auth = s.staff) =>
    post(staffUrl(s.t.id), auth);
  const myPost = (s: Setup, auth: Auth = s.customer) =>
    post(myUrl(s.t.id), auth);
  const upload = (url: string, auth: Auth) =>
    http()
      .post(url)
      .set(auth)
      .field('content', 'ek')
      .attach('files', PNG, { filename: 'a.png', contentType: 'image/png' });

  /** `count` istek art arda başarılı olmalı. */
  const fill = async (send: () => request.Test, count: number) => {
    for (let i = 0; i < count; i++) await send().expect(201);
  };

  const effects = async (s: Setup) => {
    const [row] = await seed.sql(
      `SELECT
         (SELECT count(*)::int FROM ticket_messages WHERE ticket_id=$1) AS messages,
         (SELECT count(*)::int FROM email_notifications WHERE ticket_id=$1) AS mails,
         (SELECT count(*)::int FROM ticket_attachments WHERE company_id=$2) AS attachments`,
      [s.t.id, s.a.id],
    );
    return { ...row, uploads: fakeCloud.uploads.length };
  };

  const close = (s: Setup) =>
    context.db.transaction(async (m) => {
      await m.query(
        `UPDATE tickets SET status='CLOSED', closed_at=now() WHERE id=$1`,
        [s.t.id],
      );
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,'OPEN','CLOSED','USER',$3)`,
        [s.a.id, s.t.id, s.employee],
      );
    });

  it.each([
    ['customer', 10],
    ['guest', 10],
    ['staff', 20],
  ] as const)(
    '%s dakikada %i mesaj gönderir; fazlası 429 alır ve iz bırakmaz',
    async (actor, limit) => {
      const s = await setup();
      const url = actor === 'staff' ? staffUrl(s.t.id) : myUrl(s.t.id);
      await fill(() => post(url, s[actor]), limit);
      const before = await effects(s);

      const tempDir = vi.spyOn(CloudinaryStorage.prototype, 'tempDir', 'get');
      await post(url, s[actor]).expect(429);
      await upload(url, s[actor]).expect(429);
      // Multer geçici dizini hiç sormadı: diske dosya yazılmadı.
      expect(tempDir).not.toHaveBeenCalled();
      expect(await readdir(context.tempDir)).toEqual([]);
      expect(await effects(s)).toEqual(before);

      advance(61);
      await upload(url, s[actor]).expect(201);
      expect(tempDir).toHaveBeenCalled();
    },
  );

  it('429 ortak hata biçimindedir; Retry-After kalan süredir', async () => {
    const s = await setup();
    await fill(() => myPost(s), 10);

    const first = await myPost(s).set('Origin', ORIGIN).expect(429);
    expect(first.headers['retry-after']).toBe('60');
    expect(first.headers['access-control-expose-headers']).toContain(
      'Retry-After',
    );
    expect(first.body).toEqual({
      success: false,
      statusCode: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Çok fazla istek. Lütfen daha sonra tekrar deneyin.',
      timestamp: expect.any(String),
      path: myUrl(s.t.id),
      requestId: expect.any(String),
    });

    advance(45);
    const later = await myPost(s).expect(429);
    expect(later.headers['retry-after']).toBe('15');
    advance(15);
    await myPost(s).expect(201);
  });

  it.each([
    ['customer', 10, 60],
    ['guest', 10, 60],
    ['staff', 20, 200],
  ] as const)(
    '%s saatlik sınırı dakikalık pencereler yenilense de korunur',
    async (actor, perMinute, perHour) => {
      const s = await setup();
      const url = actor === 'staff' ? staffUrl(s.t.id) : myUrl(s.t.id);
      const windows = perHour / perMinute;
      for (let i = 0; i < windows; i++) {
        await fill(() => post(url, s[actor]), perMinute);
        advance(60);
      }
      const rejected = await post(url, s[actor]).expect(429);
      expect(rejected.headers['retry-after']).toBe(String(3600 - windows * 60));

      advance(3600 - windows * 60);
      // Oturum jetonu da bir saatlik; yenisi imzalanır.
      const fresh = {
        customer: () => seed.bearer(s.customerId, s.a.id, 'customer'),
        guest: s.guestSession,
        staff: () => seed.bearer(s.employee, s.a.id),
      };
      await post(url, await fresh[actor]()).expect(201);
    },
  );

  it('Customer, Guest ve her Employee ayrı; Guest oturumları ortaktır', async () => {
    const s = await setup();
    const colleague = await seed.bearer(await seed.user(s.a.id), s.a.id);

    await fill(() => myPost(s, s.guest), 6);
    const second = await s.guestSession();
    await fill(() => myPost(s, second), 4);
    await myPost(s, s.guest).expect(429);
    await myPost(s, second).expect(429);

    await fill(() => myPost(s, s.customer), 10);
    await myPost(s, s.customer).expect(429);
    await fill(() => staffPost(s), 20);
    await staffPost(s).expect(429);
    await staffPost(s, colleague).expect(201);
  });

  it('ticketlar ve şirketler birbirinden bağımsızdır', async () => {
    const s = await setup();
    const sameCompany = await seed.ticket(s.a.id, s.employee);
    const other = await setup();

    await fill(() => staffPost(s), 20);
    await staffPost(s).expect(429);
    await post(staffUrl(sameCompany.id), s.staff).expect(201);
    await staffPost(other).expect(201);
    await fill(() => myPost(s), 10);
    await myPost(other).expect(201);
  });

  it('ticket kimliğinin büyük harfli hali aynı sayacı kullanır', async () => {
    const s = await setup();
    await fill(() => staffPost(s), 20);
    await post(staffUrl(s.t.id.toUpperCase()), s.staff).expect(429);
    await fill(() => myPost(s), 10);
    await post(myUrl(s.t.id.toUpperCase()), s.customer).expect(429);
  });

  it('eşzamanlı isteklerde sınır aşılmaz', async () => {
    const s = await setup();
    const before = await effects(s);
    const statuses = await Promise.all(
      Array.from({ length: 30 }, () => myPost(s).then((r) => r.status)),
    );
    expect(statuses.filter((x) => x === 201)).toHaveLength(10);
    expect(statuses.filter((x) => x === 429)).toHaveLength(20);
    const after = await effects(s);
    expect(after.messages - before.messages).toBe(10);
    expect(after.mails - before.mails).toBe(10);
  });

  it('401, 403, 404 ve olmayan ticket sayaç açmaz', async () => {
    const s = await setup();
    const other = await setup();
    const consume = vi.spyOn(context.app.get(RateLimitService), 'consume');

    await staffPost(s, {}).expect(401);
    await myPost(s, {}).expect(401);
    await staffPost(s, s.a.auth).expect(403);
    await staffPost(s, s.customer).expect(403);
    await myPost(s, s.staff).expect(403);
    await myPost(s, other.customer).expect(404);
    await myPost(s, other.guest).expect(404);
    await staffPost(s, other.staff).expect(404);
    for (let i = 0; i < 3; i++) {
      await post(staffUrl(randomUUID()), s.staff).expect(404);
    }
    await post(staffUrl('bozuk'), s.staff).expect(400);
    // Doğrulama ve 404 sırası değişmedi.
    await post(staffUrl(randomUUID()), s.staff, '').expect(400);

    expect(consume).not.toHaveBeenCalled();
  });

  it('yetkili ama reddedilen istekler hak harcar', async () => {
    const invalid = await setup();
    for (let i = 0; i < 10; i++) {
      await post(myUrl(invalid.t.id), invalid.customer, '').expect(400);
    }
    await myPost(invalid).expect(429);

    const closed = await setup();
    await close(closed);
    for (let i = 0; i < 20; i++) await staffPost(closed).expect(409);
    await staffPost(closed).expect(429);
  });
});
