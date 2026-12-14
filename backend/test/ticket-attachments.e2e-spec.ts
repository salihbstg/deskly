import { readdir } from 'node:fs/promises';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit.js';
import { VerificationPurpose } from '../src/email/enums/verification-purpose.enum.js';
import { TokenService } from '../src/email/services/token.service.js';
import { FileStorage } from '../src/storage/file-storage.js';
import { fakeCloud } from './utils/fake-cloudinary.js';
import { queued } from './utils/queued.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Auth = Record<string, string>;
type File = [name: string, data: Buffer, type: string];

const MB = 1_000_000;
/** Ticket toplam sınırından 19 MB sonra kalan bayt. */
const REMAINING = 20 * 1024 * 1024 - 19 * MB;
const PNG: File = [
  'resim.png',
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
  'image/png',
];
const JPEG: File = ['foto.jpg', Buffer.from('ffd8ffe000', 'hex'), 'image/jpeg'];
const PDF: File = ['belge.pdf', Buffer.from('%PDF-1.7\n'), 'application/pdf'];
const TXT: File = [
  'çalışma notu.txt',
  Buffer.from('merhaba ğüş'),
  'text/plain',
];
const big = (mb: number, extra = 0): File => [
  'b.txt',
  Buffer.alloc(mb * MB + extra, 'a'),
  'text/plain',
];

describe('Ticket ekleri (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;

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

  const http = () => request(context.app.getHttpServer());

  /** Cloudinary'deki dosyalar (kimlik dosyası hariç). */
  const stored = () =>
    [...fakeCloud.assets.keys()].filter((k) => !k.includes('/_owner/'));
  const temp = () => readdir(context.tempDir);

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
    const guestFor = (ticketId: string) =>
      seed.sign({
        sub: ticketId,
        ticketId,
        companyId: a.id,
        type: 'guest',
      });
    return {
      a,
      t,
      employee,
      staff: await seed.bearer(employee, a.id),
      customer: await seed.bearer(customerId, a.id, 'customer'),
      guest: await guestFor(t.id),
      guestFor,
    };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;

  const upload = (url: string, auth: Auth, files: File[], content = 'ek') => {
    const req = http().post(url).set(auth).field('content', content);
    for (const [filename, data, contentType] of files) {
      req.attach('files', data, { filename, contentType });
    }
    return req;
  };
  const staffUpload = (s: Setup, ...files: File[]) =>
    upload(`/tickets/${s.t.id}/messages`, s.staff, files);
  const myUpload = (s: Setup, auth: Auth, ...files: File[]) =>
    upload(`/my/tickets/${s.t.id}/messages`, auth, files);
  const records = (s: Setup) =>
    seed.sql(
      `SELECT a.* FROM ticket_attachments a WHERE company_id=$1
       ORDER BY created_at, id`,
      [s.a.id],
    );
  const messages = async (s: Setup) =>
    (
      await seed.sql('SELECT 1 FROM ticket_messages WHERE ticket_id=$1', [
        s.t.id,
      ])
    ).length;
  const binary = (
    res: request.Response,
    done: (error: Error | null, body: Buffer) => void,
  ) => {
    const chunks: Buffer[] = [];
    res.on('data', (c: Buffer) => chunks.push(c));
    res.on('end', () => done(null, Buffer.concat(chunks)));
  };

  it('dört tür yüklenir; yanıtlarda yol veya anahtar yok', async () => {
    const s = await setup();
    const first = await staffUpload(s, PNG, JPEG, TXT).expect(201);
    expect(first.body.attachments).toHaveLength(3);
    expect(Object.keys(first.body.attachments[0]).sort()).toEqual([
      'fileName',
      'id',
      'mimeType',
      'sizeBytes',
    ]);
    expect(
      first.body.attachments
        .map((a: { fileName: string }) => a.fileName)
        .sort(),
    ).toEqual(['foto.jpg', 'resim.png', 'çalışma notu.txt']);

    const other = await setup();
    const pdf = await myUpload(other, other.guest, PDF).expect(201);
    expect(pdf.body.attachments[0].mimeType).toBe('application/pdf');

    for (const [url, auth] of [
      [`/tickets/${s.t.id}`, s.staff],
      [`/tickets/${s.t.id}/messages`, s.staff],
      [`/my/tickets/${s.t.id}/messages`, s.customer],
    ] as const) {
      const res = await http().get(url).set(auth).expect(200);
      const text = JSON.stringify(res.body);
      expect(text).toContain('resim.png');
      expect(text).not.toMatch(
        /storageKey|storage_key|cloudinary|deskly\/test|signature/,
      );
    }
    for (const { storage_key } of await records(s)) {
      expect(storage_key).toMatch(
        new RegExp(
          `^(image|raw)/deskly/test/[0-9a-f-]{36}/${s.a.id}/\\d{4}/\\d{2}/[0-9a-f-]{36}\\.(png|jpg|txt)$`,
        ),
      );
    }
    expect(await temp()).toEqual([]);
  });

  it('geçersiz içerik, uzantı, tür, ad ve boyut reddedilir', async () => {
    const s = await setup();
    const before = [await messages(s), stored().length];
    const bad: File[] = [
      ['a.png', Buffer.from('düz metin'), 'image/png'],
      ['a.pdf', PNG[1], 'application/pdf'],
      ['a.png', PNG[1], 'image/jpeg'],
      ['a', TXT[1], 'text/plain'],
      ['a.txt', Buffer.from([0xc3, 0x28]), 'text/plain'],
      ['a.txt', Buffer.from([0x61, 0x00]), 'text/plain'],
      ['a.txt', Buffer.alloc(0), 'text/plain'],
    ];
    for (const file of bad) await staffUpload(s, PNG, file).expect(400);
    fakeCloud.uploads.length = 0;
    await staffUpload(s, big(10, 1)).expect(413);
    await staffUpload(s, PNG, big(10, 1)).expect(413);
    // Her biri sınır altında, istek toplamı 20 MiB üzerinde.
    await staffUpload(s, big(7), big(7), big(7)).expect(413);
    expect(fakeCloud.uploads).toEqual([]);
    await staffUpload(s, PNG, PNG, PNG, PNG).expect(400);
    await upload(`/tickets/${s.t.id}/messages`, s.staff, [PNG], ' ').expect(
      400,
    );
    expect(await records(s)).toEqual([]);
    expect([await messages(s), stored().length]).toEqual(before);
  });

  it('dosya adı yol oluşturmaz', async () => {
    const s = await setup();
    const res = await staffUpload(s, [
      '../../..\\kötü.txt',
      TXT[1],
      'text/plain',
    ]).expect(201);
    expect(res.body.attachments[0].fileName).toBe('kötü.txt');
    expect((await records(s))[0].storage_key).not.toContain('kötü');
  });

  it('ticket başına 3 dosya ve 20 MiB sınırı', async () => {
    const s = await setup();
    await staffUpload(s, PNG, PNG).expect(201);
    await myUpload(s, s.customer, PNG, PNG).expect(409);
    await myUpload(s, s.customer, PNG).expect(201);
    await staffUpload(s, PNG).expect(409);
    expect(await records(s)).toHaveLength(3);

    const t = await setup();
    await staffUpload(t, big(10)).expect(201);
    await myUpload(t, t.customer, big(9)).expect(201);
    await myUpload(t, t.customer, big(0, REMAINING + 1)).expect(409);
    await myUpload(t, t.customer, big(0, REMAINING)).expect(201);
    expect(await temp()).toEqual([]);
  }, 60_000);

  it('eşzamanlı yüklemeler sınırı aşamaz', async () => {
    const s = await setup();
    const statuses = await queued(context, s.a.id, [
      () => staffUpload(s, PNG, PNG).then((r) => r),
      () => myUpload(s, s.customer, PNG, PNG).then((r) => r),
    ]);
    expect(statuses.sort((x, y) => x - y)).toEqual([201, 409]);
    expect(await records(s)).toHaveLength(2);
    expect(await temp()).toEqual([]);
  });

  it('CLOSED ve yetkisiz yüklemeler reddedilir, dosya kalmaz', async () => {
    const s = await setup();
    const other = await setup();
    const before = stored().length;
    await upload(`/tickets/${s.t.id}/messages`, {}, [PNG]).expect(401);
    await upload(
      `/tickets/${s.t.id}/messages`,
      await seed.bearer(s.a.founderId, s.a.id),
      [PNG],
    ).expect(403);
    await upload(`/tickets/${s.t.id}/messages`, other.staff, [PNG]).expect(404);
    await myUpload(s, other.customer, PNG).expect(404);
    await context.db.transaction(async (m) => {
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
    await staffUpload(s, PNG).expect(409);
    // Misafirin kapalı ticket'ta oturumu geçersizdir (iş kuralı 8.2).
    await myUpload(s, s.guest, PNG).expect(401);
    expect(stored().length).toBe(before);
  });

  it('JSON mesajı ve multipart/JSON misafir ticket açma', async () => {
    const s = await setup();
    const json = await http()
      .post(`/tickets/${s.t.id}/messages`)
      .set(s.staff)
      .send({ content: 'yalnız metin' })
      .expect(201);
    expect(json.body.attachments).toEqual([]);

    await seed.sql(
      `UPDATE companies SET customer_access_mode='OPEN' WHERE id=$1`,
      [s.a.id],
    );
    const [{ id: categoryId }] = await seed.sql(
      `INSERT INTO categories(company_id,name) VALUES ($1,'Genel') RETURNING id`,
      [s.a.id],
    );
    let visitor = 0;
    const token = async () =>
      (
        await context.app
          .get(TokenService, { strict: false })
          .issue(context.app.get(DataSource).manager, {
            companyId: s.a.id,
            email: `misafir${++visitor}@x.com`,
            purpose: VerificationPurpose.TICKET_CREATION,
            ticketId: null,
          })
      ).raw;
    const create = async (file: File) =>
      http()
        .post('/tickets')
        .set('X-Verification-Token', await token())
        .field('categoryId', categoryId)
        .field('subject', 'Konu')
        .field('message', 'Mesaj')
        .field('companyId', 'yok-sayılır')
        .attach('files', file[1], {
          filename: file[0],
          contentType: file[2],
        });

    const created = await create(PDF);
    expect(created.status).toBe(201);
    const detail = await http()
      .get(`/tickets/${created.body.id}`)
      .set(s.staff)
      .expect(200);
    expect(detail.body.messages[0].attachments[0].fileName).toBe('belge.pdf');

    expect((await create(['x.pdf', PNG[1], 'application/pdf'])).status).toBe(
      400,
    );
    await http()
      .post('/tickets')
      .send({
        categoryId,
        subject: 'Konu',
        message: 'Mesaj',
        verificationToken: await token(),
      })
      .expect(201);
    expect(await temp()).toEqual([]);
  });

  it('indirme yetkileri ve güvenlik başlıkları', async () => {
    const s = await setup();
    const sent = await staffUpload(s, TXT).expect(201);
    const id = sent.body.attachments[0].id as string;
    const get = (url: string, auth: Auth) =>
      http().get(url).set(auth).buffer(true).parse(binary);
    const staffUrl = `/tickets/${s.t.id}/attachments/${id}`;
    const myUrl = `/my/tickets/${s.t.id}/attachments/${id}`;

    for (const [url, auth] of [
      [staffUrl, s.staff],
      [myUrl, s.customer],
      [myUrl, s.guest],
    ] as const) {
      const res = await get(url, auth).expect(200);
      expect(res.body).toEqual(TXT[1]);
      expect(res.headers['content-disposition']).toBe(
        `attachment; filename="_al__ma notu.txt"; filename*=UTF-8''${encodeURIComponent(TXT[0])}`,
      );
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['cache-control']).toBe('private, no-store');
    }

    const other = await setup();
    const second = await seed.ticket(s.a.id, s.employee);
    await http().get(staffUrl).expect(401);
    // Founder kendi şirketinin ekini indirir; başka şirketinki 404.
    await http().get(staffUrl).set(s.a.auth).expect(200);
    await http().get(staffUrl).set(other.a.auth).expect(404);
    await http()
      .get(myUrl)
      .set(await seed.bearer(s.a.founderId, s.a.id))
      .expect(403);
    await http().get(staffUrl).set(other.staff).expect(404);
    await http().get(myUrl).set(other.customer).expect(404);
    await http()
      .get(myUrl)
      .set(await s.guestFor(second.id))
      .expect(404);
    // Ek, başka ticket yolundan alınamaz.
    await http()
      .get(`/tickets/${second.id}/attachments/${id}`)
      .set(s.staff)
      .expect(404);
    await http()
      .get(`/my/tickets/${second.id}/attachments/${id}`)
      .set(await s.guestFor(second.id))
      .expect(404);

    await seed.sql(
      'INSERT INTO blocked_emails(company_id,email,blocked_by_id) VALUES ($1,$2,$3)',
      [s.a.id, s.t.email, s.employee],
    );
    await get(myUrl, s.customer).expect(200);
    await get(myUrl, s.guest).expect(200);
  });

  it('ticket kapanınca aynı misafir oturumu okuyamaz; müşteri okumaya devam eder', async () => {
    const s = await setup();
    const sent = await staffUpload(s, TXT).expect(201);
    const base = `/my/tickets/${s.t.id}`;
    const urls = [
      base,
      `${base}/messages`,
      `${base}/attachments/${sent.body.attachments[0].id}`,
    ];
    for (const url of urls) await http().get(url).set(s.guest).expect(200);

    await http()
      .patch(`/tickets/${s.t.id}/status`)
      .set(s.staff)
      .send({ status: 'CLOSED' })
      .expect(200);

    for (const url of urls) {
      await http().get(url).set(s.guest).expect(401);
      await http().get(url).set(s.customer).expect(200);
    }
  });

  it('DB, taşıma ve commit hatalarında kayıt ve dosya kalmaz', async () => {
    const s = await setup();
    const before = [await messages(s), stored().length];
    const unchanged = async () => {
      expect(await records(s)).toEqual([]);
      expect([await messages(s), stored().length]).toEqual(before);
    };
    await seed.sql(
      `CREATE FUNCTION fail_test() RETURNS trigger LANGUAGE plpgsql AS
       $$ BEGIN RAISE EXCEPTION 'test' USING ERRCODE = '23514'; END $$`,
    );
    // Dosyalar taşındıktan sonraki INSERT hatası.
    await seed.sql(
      `CREATE TRIGGER t_fail BEFORE INSERT ON email_notifications
       FOR EACH ROW EXECUTE FUNCTION fail_test()`,
    );
    await staffUpload(s, PNG, JPEG).expect(500);
    await unchanged();
    await seed.sql('DROP TRIGGER t_fail ON email_notifications');
    // COMMIT anında reddedilen transaction.
    await seed.sql(
      `CREATE CONSTRAINT TRIGGER t_fail AFTER INSERT ON ticket_attachments
       DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_test()`,
    );
    await staffUpload(s, PNG, JPEG).expect(500);
    await unchanged();
    await seed.sql('DROP TRIGGER t_fail ON ticket_attachments');

    const storage = context.app.get(FileStorage, { strict: false });
    const commit = storage.commit.bind(storage);
    const spy = vi
      .spyOn(storage, 'commit')
      .mockImplementationOnce(commit)
      .mockRejectedValueOnce(new Error('disk'));
    await staffUpload(s, PNG, JPEG).expect(500);
    spy.mockRestore();
    await unchanged();
    expect(await temp()).toEqual([]);
  });

  it('asset türleri, teslim tipi ve imzalı indirme', async () => {
    const s = await setup();
    fakeCloud.uploads.length = 0;
    await staffUpload(s, PNG, JPEG, TXT).expect(201);
    const other = await setup();
    const pdf = await staffUpload(other, PDF).expect(201);
    expect(
      fakeCloud.uploads
        .map((u) => [u.resource_type, u.type])
        .sort((a, b) => a[0].localeCompare(b[0])),
    ).toEqual([
      ['image', 'authenticated'],
      ['image', 'authenticated'],
      ['raw', 'authenticated'],
      ['raw', 'authenticated'],
    ]);
    expect(new Set(fakeCloud.uploads.map((u) => u.public_id)).size).toBe(4);
    for (const { public_id } of fakeCloud.uploads) {
      expect(public_id).not.toMatch(/resim|foto|belge|notu/);
    }

    fakeCloud.downloads.length = 0;
    const id = pdf.body.attachments[0].id as string;
    const url = `/tickets/${other.t.id}/attachments/${id}`;
    await http().get(url).set(s.staff).expect(404);
    await http().get(url).expect(401);
    expect(fakeCloud.downloads).toEqual([]);

    const now = Math.floor(Date.now() / 1000);
    const res = await http()
      .get(url)
      .set(other.staff)
      .buffer(true)
      .parse(binary)
      .expect(200);
    expect(res.body).toEqual(PDF[1]);
    const [signed] = fakeCloud.downloads;
    expect(signed).toMatchObject({
      resource_type: 'raw',
      type: 'authenticated',
      format: '',
      attachment: true,
    });
    expect(signed.public_id).toMatch(/\.pdf$/);
    expect(signed.expires_at - now).toBeLessThanOrEqual(61);

    fakeCloud.assets.delete(`raw/${signed.public_id}`);
    await http().get(url).set(other.staff).expect(404);
  });

  it('upload ve silme hataları güvenli yönetilir', async () => {
    const s = await setup();
    const before = [await messages(s), stored().length];
    fakeCloud.fail.upload = 500;
    const failed = await staffUpload(s, PNG).expect(500);
    expect(JSON.stringify(failed.body)).not.toContain('test-secret');
    fakeCloud.fail.upload = 400;
    await staffUpload(s, PNG).expect(400);
    fakeCloud.fail = {};
    expect(await records(s)).toEqual([]);
    expect([await messages(s), stored().length]).toEqual(before);

    // İkinci yükleme patlar, ilkinin silinmesi de başarısız olur.
    const storage = context.app.get(FileStorage, { strict: false });
    const commit = storage.commit.bind(storage);
    const spy = vi
      .spyOn(storage, 'commit')
      .mockImplementationOnce(commit)
      .mockRejectedValueOnce(new Error('ağ'));
    fakeCloud.fail.destroy = 500;
    await staffUpload(s, PNG, JPEG).expect(500);
    spy.mockRestore();
    fakeCloud.fail = {};
    expect(await records(s)).toEqual([]);
    expect(stored().length).toBe((before[1] as number) + 1);
  });

  it('yükleme sırasında DB transaction veya kilit tutulmaz', async () => {
    const s = await setup();
    let checks = 0;
    fakeCloud.onUpload = async () => {
      const [{ n }] = await seed.sql(
        `SELECT count(*)::int AS n FROM pg_stat_activity
         WHERE datname=current_database() AND state='idle in transaction'`,
      );
      expect(n).toBe(0);
      await context.db.transaction((m) =>
        m.query('SELECT 1 FROM companies WHERE id=$1 FOR UPDATE NOWAIT', [
          s.a.id,
        ]),
      );
      checks++;
    };
    try {
      await staffUpload(s, PNG).expect(201);
      await myUpload(s, s.customer, TXT).expect(201);
    } finally {
      fakeCloud.onUpload = undefined;
    }
    expect(checks).toBe(2);
  });

  it('5 sn süren yükleme aynı şirketteki mesajı bekletmez', async () => {
    const s = await setup();
    let started!: () => void;
    const uploading = new Promise<void>((resolve) => (started = resolve));
    let finished = false;
    fakeCloud.onUpload = async () => {
      started();
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      finished = true;
    };
    try {
      const slow = staffUpload(s, PNG).then((r) => r.status);
      await uploading;
      await http()
        .post(`/tickets/${s.t.id}/messages`)
        .set(s.staff)
        .send({ content: 'beklemeyen' })
        .expect(201);
      expect(finished).toBe(false);
      expect(await slow).toBe(201);
    } finally {
      fakeCloud.onUpload = undefined;
    }
  });
});
