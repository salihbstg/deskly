import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpException,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { RateLimitService } from '../src/common/rate-limit.js';
import { currentRequest } from '../src/common/request-context.js';
import { Public } from '../src/security/decorators/auth.decorators.js';
import { StorageError } from '../src/storage/cloudinary-storage.js';
import { fakeCloud } from './utils/fake-cloudinary.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

const HTTP: Record<string, () => Error> = {
  400: () => new BadRequestException(),
  401: () => new UnauthorizedException(),
  403: () => new ForbiddenException(),
  404: () => new NotFoundException(),
  409: () => new ConflictException(),
  413: () => new PayloadTooLargeException(),
  429: () => new HttpException('Yavaşlayın.', 429),
  500: () => new InternalServerErrorException('gizli iç ayrıntı'),
  crash: () => new Error('postgres://u:gizli@db SELECT * FROM users'),
  storage: () => new StorageError('upload', 500),
};

/** Yalnızca testte: hata kaynaklarını doğrudan tetikler. */
@Public()
@Controller('probe')
class ProbeController {
  constructor(private readonly dataSource: DataSource) {}

  @Get('throw/:kind')
  throwError(@Param('kind') kind: string): never {
    throw HTTP[kind]();
  }

  @Get('db/:kind')
  async database(@Param('kind') kind: string): Promise<void> {
    const run = (sql: string, params: unknown[] = []) =>
      this.dataSource.query(sql, params);
    const email = 'gizli@x.com';
    const user = `INSERT INTO users(company_id,email,full_name,role)
                  VALUES ($1,$2,'gizli ad','EMPLOYEE')`;
    if (kind === 'unique') {
      const [{ id }] = await run(
        `INSERT INTO companies(name) VALUES ('c') RETURNING id`,
      );
      await run(user, [id, email]);
      await run(user, [id, email]);
    }
    if (kind === 'foreign-key') await run(user, [randomUUID(), email]);
    if (kind === 'check') {
      await run('INSERT INTO companies(name,auto_close_hours) VALUES ($1,0)', [
        email,
      ]);
    }
    if (kind === 'not-null') {
      await run('INSERT INTO companies(name) VALUES (NULL)');
    }
    if (kind === 'unexpected') {
      await run('SELECT * FROM olmayan_tablo WHERE email=$1', [email]);
    }
  }

  @Get('context')
  async context(@Query('ms') ms: string) {
    await new Promise((resolve) => setTimeout(resolve, Number(ms)));
    return { requestId: currentRequest().requestId };
  }
}

type File = [name: string, data: Buffer, type: string];

const PNG: File = [
  'resim.png',
  Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
  'image/png',
];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('Merkezi hata yönetimi (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  const logged: unknown[][] = [];
  const logs = () => JSON.stringify(logged);

  beforeAll(async () => {
    context = await createTestApp([ProbeController]);
    seed = seeder(context);
    for (const level of ['warn', 'error'] as const) {
      vi.spyOn(Logger.prototype, level).mockImplementation((...args) => {
        logged.push(args);
      });
    }
  }, 60_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await context.close();
  });

  beforeEach(() => {
    context.app.get(RateLimitService, { strict: false })['windows'].clear();
  });

  const http = () => request(context.app.getHttpServer());

  /** Standart gövde ve başlıkla tutarlı istek kimliği. */
  const expectError = (res: request.Response, status: number, code: string) => {
    expect(res.status).toBe(status);
    expect(res.body).toMatchObject({
      success: false,
      statusCode: status,
      code,
    });
    expect(res.body.message).toEqual(expect.any(String));
    expect(res.body.path).toEqual(expect.stringMatching(/^\//));
    expect(new Date(res.body.timestamp).toISOString()).toBe(res.body.timestamp);
    expect(res.body.requestId).toMatch(UUID);
    expect(res.headers['x-request-id']).toBe(res.body.requestId);
    expect(res.body).not.toHaveProperty('stack');
    return res.body;
  };

  it.each([
    ['400', 400, 'BAD_REQUEST'],
    ['401', 401, 'UNAUTHORIZED'],
    ['403', 403, 'FORBIDDEN'],
    ['404', 404, 'RESOURCE_NOT_FOUND'],
    ['409', 409, 'RESOURCE_CONFLICT'],
    ['413', 413, 'PAYLOAD_TOO_LARGE'],
    ['429', 429, 'RATE_LIMIT_EXCEEDED'],
    ['500', 500, 'INTERNAL_SERVER_ERROR'],
    ['crash', 500, 'INTERNAL_SERVER_ERROR'],
    ['storage', 500, 'STORAGE_UNAVAILABLE'],
  ])('%s → standart yanıt', async (kind, status, code) => {
    const res = await http().get(`/probe/throw/${kind}?token=gizli`);
    const body = expectError(res, status, code);
    expect(body.path).toBe(`/probe/throw/${kind}`);
    expect(res.text).not.toMatch(/gizli|SELECT|postgres|\bat /);
  });

  it.each([
    ['unique', 409, 'RESOURCE_CONFLICT', '23505'],
    ['foreign-key', 409, 'RESOURCE_CONFLICT', '23503'],
    ['check', 500, 'INTERNAL_SERVER_ERROR', '23514'],
    ['not-null', 500, 'INTERNAL_SERVER_ERROR', '23502'],
    ['unexpected', 500, 'INTERNAL_SERVER_ERROR', '42P01'],
  ])('DB %s hatası', async (kind, status, code, sqlState) => {
    const res = await http().get(`/probe/db/${kind}`);
    expectError(res, status, code);
    expect(res.text).not.toMatch(/gizli|INSERT|SELECT|constraint|olmayan/i);
    expect(logs()).toContain(`code=${sqlState}`);
  });

  it('bilinmeyen route ve rate limit', async () => {
    expectError(await http().get('/yok'), 404, 'RESOURCE_NOT_FOUND');
    const login = () => http().post('/auth/staff/sessions').send({});
    for (let i = 0; i < 10; i++) await login();
    expectError(await login(), 429, 'RATE_LIMIT_EXCEEDED');
  });

  it('bozuk ve çok büyük JSON gövdesi içeriği yansıtmaz', async () => {
    const send = (body: string) =>
      http()
        .post('/auth/staff/sessions')
        .set('Content-Type', 'application/json')
        .send(body);
    const broken = await send('{"password": gizli-parola');
    expectError(broken, 400, 'BAD_REQUEST');
    expect(broken.text).not.toContain('gizli');
    const huge = await send(JSON.stringify({ token: 'g'.repeat(200_000) }));
    expectError(huge, 413, 'PAYLOAD_TOO_LARGE');
  });

  it('doğrulama: çoklu ve iç içe hatalar, değerler yansımaz', async () => {
    // Hesap uçları kimliksizdir: biçimsiz adres doğrulamaya takılır.
    const account = await http()
      .post('/auth/account/setup-requests')
      .send({ email: 'gizli-adres' });
    expectError(account, 400, 'VALIDATION_ERROR');
    expect(account.text).not.toContain('gizli');

    const { auth } = await seeder(context).account();
    const res = await http()
      .post('/companies')
      .set(auth)
      .send({ name: '', founder: { fullName: '' } });
    const body = expectError(res, 400, 'VALIDATION_ERROR');
    expect(body.message).toBe('Gönderilen bilgiler geçersiz.');
    expect(body.details).toEqual(
      expect.arrayContaining([
        { field: 'name', message: 'Şirket adı boş bırakılamaz.' },
        { field: 'founder.fullName', message: 'Kurucu adı boş bırakılamaz.' },
      ]),
    );
    expect(res.text).not.toContain('gizli');
  });

  it('geçersiz UUID parametresi doğrulama hatasıdır', async () => {
    const res = await http().get('/public/companies/abc/categories');
    expectError(res, 400, 'VALIDATION_ERROR');
  });

  it('JWT: eksik, geçersiz, süresi dolmuş, yanlış tür ve rol', async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    const t = await seed.ticket(a.id, employee);
    const jwt = context.app.get(JwtService, { strict: false });
    const expired = await jwt.signAsync(
      { sub: employee, companyId: a.id, type: 'staff' },
      { expiresIn: -10 },
    );
    const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

    expectError(await http().get('/tickets'), 401, 'UNAUTHORIZED');
    expectError(
      await http().get('/tickets').set(bearer('gizli.jwt.degeri')),
      401,
      'INVALID_TOKEN',
    );
    expectError(
      await http().get('/tickets').set(bearer(expired)),
      401,
      'TOKEN_EXPIRED',
    );
    const guest = await seed.sign({
      sub: t.id,
      ticketId: t.id,
      companyId: a.id,
      type: 'guest',
    });
    expectError(await http().get('/tickets').set(guest), 403, 'FORBIDDEN');
    const staff = await seed.bearer(employee, a.id);
    expectError(
      await http().get(`/my/tickets/${t.id}`).set(staff),
      403,
      'FORBIDDEN',
    );
    expectError(await http().get('/companies').set(staff), 403, 'FORBIDDEN');
    expectError(
      await http()
        .post('/auth/staff/sessions')
        .send({ token: 'gizli'.repeat(8) }),
      401,
      'VERIFICATION_LINK_INVALID',
    );
  });

  it('iş kuralı kodları', async () => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    const t = await seed.ticket(a.id, employee);
    const staff = await seed.bearer(employee, a.id);
    const post = () =>
      http()
        .post(`/tickets/${t.id}/messages`)
        .set(staff)
        .send({ content: 'gizli mesaj' });

    expectError(
      await http().delete(`/users/${a.founderId}`).set(a.auth),
      409,
      'LAST_FOUNDER_PROTECTED',
    );
    await context.db.transaction(async (m) => {
      await m.query(
        `UPDATE tickets SET status='CLOSED', closed_at=now() WHERE id=$1`,
        [t.id],
      );
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,'OPEN','CLOSED','USER',$3)`,
        [a.id, t.id, employee],
      );
    });
    expectError(await post(), 409, 'TICKET_CLOSED');
    await seed.sql('UPDATE companies SET is_active=false WHERE id=$1', [a.id]);
    // Pasif şirketin oturumu geçersizdir; durum sızdırılmaz.
    expectError(await post(), 401, 'UNAUTHORIZED');
  });

  it('dosya hataları (Multer ve doğrulama)', async () => {
    const setup = async () => {
      const a = await seed.company();
      const employee = await seed.user(a.id);
      const t = await seed.ticket(a.id, employee);
      return { id: t.id, auth: await seed.bearer(employee, a.id) };
    };
    const s = await setup();
    const upload = (target: typeof s, ...files: File[]) => {
      const req = http()
        .post(`/tickets/${target.id}/messages`)
        .set(target.auth)
        .field('content', 'gizli mesaj');
      for (const [filename, data, contentType] of files) {
        req.attach('files', data, { filename, contentType });
      }
      return req;
    };

    expectError(
      await upload(s, ['b.txt', Buffer.alloc(10_000_001, 'a'), 'text/plain']),
      413,
      'PAYLOAD_TOO_LARGE',
    );
    expectError(await upload(s, PNG, PNG, PNG, PNG), 400, 'BAD_REQUEST');
    expectError(
      await upload(s, ['gizli.png', Buffer.from('png değil'), 'image/png']),
      400,
      'UNSUPPORTED_FILE_TYPE',
    );
    await upload(s, PNG, PNG, PNG).expect(201);
    expectError(await upload(s, PNG), 409, 'ATTACHMENT_LIMIT_EXCEEDED');
    expectError(
      await http()
        .get(`/tickets/${s.id}/attachments/${randomUUID()}`)
        .set(s.auth),
      404,
      'RESOURCE_NOT_FOUND',
    );

    const other = await setup();
    fakeCloud.fail.upload = 500;
    const failed = await upload(other, PNG);
    fakeCloud.fail = {};
    expectError(failed, 500, 'STORAGE_UNAVAILABLE');
    expect(failed.text).not.toMatch(/test-secret|test-key|Cloudinary/);
  });

  it('istek kimliği: üretilir, geçerliyse korunur, geçersizse değişir', async () => {
    const get = (id?: string) => {
      const req = http().get('/probe/context?ms=0');
      return id === undefined ? req : req.set('X-Request-Id', id);
    };
    const generated = await get();
    expect(generated.headers['x-request-id']).toMatch(UUID);
    expect(generated.body.requestId).toBe(generated.headers['x-request-id']);

    const id = randomUUID();
    expect((await get(id)).body.requestId).toBe(id);

    const invalid = await get('gizli status=200 sahte');
    expect(invalid.headers['x-request-id']).toMatch(UUID);
  });

  it('eşzamanlı isteklerin kimlikleri karışmaz', async () => {
    const ids = Array.from({ length: 10 }, () => randomUUID());
    const results = await Promise.all(
      ids.map((id, i) =>
        http()
          .get(`/probe/context?ms=${(10 - i) * 10}`)
          .set('X-Request-Id', id),
      ),
    );
    expect(results.map((r) => r.body.requestId)).toEqual(ids);

    const errors = await Promise.all(
      ids.map((id) => http().get('/probe/db/unique').set('X-Request-Id', id)),
    );
    expect(errors.map((r) => r.body.requestId)).toEqual(ids);
    for (const id of ids) {
      expect(logged.filter(([line]) => String(line).includes(id))).toHaveLength(
        1,
      );
    }
  });

  it('log satırı izlenebilirdir ve hassas veri içermez', () => {
    expect(logs()).toMatch(
      /requestId=[0-9a-f-]{36} method=GET path=\/probe\/throw\/crash status=500 code=INTERNAL_SERVER_ERROR type=Error/,
    );
    expect(logs()).not.toMatch(
      /gizli|@x\.com|Bearer|eyJ|test-secret|INSERT INTO|SELECT \*/,
    );
  });
});
