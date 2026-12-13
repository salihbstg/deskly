import { randomUUID } from 'node:crypto';
import { readdir, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { FileStorage } from '../src/storage/file-storage.js';
import { AttachmentCleanupService } from '../src/ticket/attachments/attachment-cleanup.service.js';
import { fakeCloud } from './utils/fake-cloudinary.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

const OLD = new Date(Date.now() - 48 * 60 * 60 * 1000);
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

/** image public_id uzantısızdır. */
const assetId = (key: string) =>
  key.startsWith('image/') ? key.replace(/\.\w+$/, '') : key;

const put = (id: string, created_at = OLD) =>
  fakeCloud.assets.set(id, { data: Buffer.from('x'), created_at });

const snapshot = () => [...fakeCloud.assets.keys()].sort();

describe('Ek temizliği (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let storage: FileStorage;
  let cleanup: AttachmentCleanupService;
  let companyId: string;
  let recorded: string[];
  const environment = { ...process.env };

  const get = <T>(type: abstract new (...args: never[]) => T): T =>
    context.app.get(type as never, { strict: false });

  beforeAll(async () => {
    context = await createTestApp();
    storage = get(FileStorage);
    cleanup = get(AttachmentCleanupService);
    const seed = seeder(context);
    const company = await seed.company();
    companyId = company.id;
    const employee = await seed.user(companyId);
    const ticket = await seed.ticket(companyId, employee);
    await request(context.app.getHttpServer())
      .post(`/tickets/${ticket.id}/messages`)
      .set(await seed.bearer(employee, companyId))
      .field('content', 'ek')
      .attach('files', PNG, 'a.png')
      .attach('files', Buffer.from('metin'), 'b.txt')
      .expect(201);
    recorded = (
      await seed.sql('SELECT storage_key FROM ticket_attachments')
    ).map((r: { storage_key: string }) => r.storage_key);
  }, 60_000);

  afterAll(async () => {
    Object.assign(process.env, environment);
    await context.close();
  });

  let env: NodeJS.ProcessEnv;
  beforeEach(() => {
    env = { ...process.env };
    // Kayıtlı asset'ler de yaşlı: yalnızca DB kaydı onları korur.
    for (const asset of fakeCloud.assets.values()) asset.created_at = OLD;
  });
  afterEach(() => {
    Object.assign(process.env, env);
    vi.restoreAllMocks();
    // Yalnızca kayıtlı dosyalar ve sahiplik kaydı kalsın.
    const keep = recorded.map(assetId);
    for (const id of fakeCloud.assets.keys()) {
      if (!keep.includes(id) && !id.includes('/_owner/')) {
        fakeCloud.assets.delete(id);
      }
    }
  });

  const orphan = () => {
    const key = storage.createKey(companyId, 'text/plain');
    put(assetId(key));
    return key;
  };
  const tempFile = async (age?: Date) => {
    const path = join(context.tempDir, `${randomUUID()}.part`);
    await writeFile(path, 'x');
    if (age) await utimes(path, age, age);
    return path;
  };
  const advisoryLocks = async () =>
    (
      await context.db.query(
        `SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory'
         AND database=(SELECT oid FROM pg_database WHERE datname=current_database())`,
      )
    )[0].n as number;

  it('dry-run hiçbir asset veya yerel dosyayı silmez', async () => {
    const key = orphan();
    const temp = await tempFile(OLD);
    const all = snapshot();
    const report = await cleanup.run();
    expect(report).toMatchObject({
      dryRun: true,
      aborted: false,
      skipped: false,
      missing: [],
    });
    expect(report.orphans).toEqual([key]);
    expect(report.temp).toContain(temp);
    expect(snapshot()).toEqual(expect.arrayContaining(all));
    expect(await readdir(context.tempDir)).toContain(temp.slice(-41));
  });

  it('silme modu yalnızca kendi kurulumunun sahipsiz dosyalarını siler', async () => {
    const key = orphan();
    const fresh = storage.createKey(companyId, 'image/png');
    put(assetId(fresh), new Date());
    const own = `deskly/test/${storage.installationId}/`;
    const foreign = [
      'raw/baska-proje/dosya.txt',
      assetId(key).replace('deskly/test/', 'deskly/production/'),
      assetId(key).replace(own, `deskly/test/${randomUUID()}/`),
      // Kurulum kimliği öncesi düzen.
      assetId(key).replace(own, 'deskly/test/'),
    ];
    for (const id of foreign) put(id);
    const oldTemp = await tempFile(OLD);
    const newTemp = await tempFile();
    const unknown = join(context.tempDir, 'baska.txt');
    await writeFile(unknown, 'x');
    await utimes(unknown, OLD, OLD);

    process.env.STORAGE_CLEANUP_MODE = 'delete';
    const report = await cleanup.run();
    expect(report).toMatchObject({ aborted: false, orphans: [key] });
    expect(snapshot()).not.toContain(assetId(key));
    expect(snapshot()).toEqual(
      expect.arrayContaining([
        ...recorded.map(assetId),
        assetId(fresh),
        ...foreign,
      ]),
    );
    const left = await readdir(context.tempDir);
    expect(left).not.toContain(oldTemp.slice(-41));
    expect(left).toEqual(
      expect.arrayContaining([newTemp.slice(-41), 'baska.txt']),
    );

    await storage.remove(recorded[0]);
    await storage.remove(recorded[0]);
    expect((await cleanup.run()).missing).toHaveLength(1);
    put(assetId(recorded[0]));
  });

  it('kurulum kimliği veya sahiplik uyuşmazsa silinmez', async () => {
    orphan();
    process.env.STORAGE_CLEANUP_MODE = 'delete';
    await cleanup.run();
    orphan();
    const all = snapshot();
    const expectAbort = async (reason: string) => {
      expect(await cleanup.run()).toMatchObject({ aborted: true, reason });
      expect(snapshot()).toEqual(expect.arrayContaining(all));
    };

    for (const id of ['', 'uuid-degil']) {
      process.env.STORAGE_INSTALLATION_ID = id;
      await expectAbort('installation-id');
    }
    process.env.STORAGE_INSTALLATION_ID = randomUUID();
    await expectAbort('foreign-records');
    process.env.STORAGE_INSTALLATION_ID = env.STORAGE_INSTALLATION_ID;
    process.env.CLOUDINARY_CLOUD_NAME = 'yanlis-cloud';
    await expectAbort('storage-mismatch');
    process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';

    // Aynı kimlik başka bir veritabanına kopyalanmış.
    const current = snapshot().find((id) => id.includes('/_owner/'))!;
    fakeCloud.assets.delete(current);
    put(current.replace(/[0-9a-f]{64}/, 'f'.repeat(64)));
    expect(await cleanup.run()).toMatchObject({
      aborted: true,
      reason: 'marker',
    });
    fakeCloud.assets.clear();
    for (const key of recorded) put(assetId(key));
  });

  it('beklenenden fazla aday varsa hiçbir şey silinmez', async () => {
    process.env.STORAGE_CLEANUP_MODE = 'delete';
    const expectBlocked = async (count: number) => {
      const before = snapshot();
      const report = await cleanup.run();
      expect(report).toMatchObject({ aborted: true, reason: 'threshold' });
      expect(report.orphans).toHaveLength(count);
      expect(snapshot()).toEqual(expect.arrayContaining(before));
    };

    orphan();
    orphan();
    process.env.STORAGE_CLEANUP_MAX_DELETES = '1';
    await expectBlocked(2);
    process.env.STORAGE_CLEANUP_MAX_DELETES = 'bozuk';
    await expectBlocked(2);
    // Oran eşiği: 13 dosyanın 11'i.
    process.env.STORAGE_CLEANUP_MAX_DELETES = '';
    for (let i = 0; i < 9; i++) orphan();
    await expectBlocked(11);
    process.env.STORAGE_CLEANUP_MAX_DELETE_RATIO = '1';
    const report = await cleanup.run();
    expect(report).toMatchObject({ aborted: false });
    expect(report.orphans).toHaveLength(11);
    expect(snapshot()).not.toContain(assetId(report.orphans[0]));
  });

  it('aynı anda tek örnek çalışır ve kilit hata sonrası bırakılır', async () => {
    const second = new AttachmentCleanupService(
      get(DataSource),
      storage,
      get(ConfigService),
    );
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const list = storage.list.bind(storage);
    const spy = vi.spyOn(storage, 'list').mockImplementationOnce(async () => {
      await gate;
      return list();
    });
    const first = cleanup.run();
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    expect(await second.run()).toMatchObject({ skipped: true, orphans: [] });
    expect(spy).toHaveBeenCalledTimes(1);
    release();
    expect(await first).toMatchObject({ skipped: false });
    expect(await advisoryLocks()).toBe(0);

    spy.mockRejectedValueOnce(new Error('ağ'));
    await expect(cleanup.run()).rejects.toThrow('ağ');
    expect(await advisoryLocks()).toBe(0);
    expect(await second.run()).toMatchObject({ skipped: false });

    fakeCloud.fail.admin = 500;
    await expect(cleanup.tick()).resolves.toBeUndefined();
    fakeCloud.fail = {};
    expect(await advisoryLocks()).toBe(0);
  });
});

describe('Cloudinary erişilemezken açılış (e2e)', () => {
  afterAll(() => {
    fakeCloud.fail = {};
  });

  it('uygulama açılır ve ticket akışları çalışır', async () => {
    fakeCloud.fail = { admin: 500, upload: 500 };
    const context = await createTestApp();
    try {
      const seed = seeder(context);
      const company = await seed.company();
      const employee = await seed.user(company.id);
      const ticket = await seed.ticket(company.id, employee);
      const auth = await seed.bearer(employee, company.id);
      const http = request(context.app.getHttpServer());
      await http
        .post(`/tickets/${ticket.id}/messages`)
        .set(auth)
        .send({ content: 'merhaba' })
        .expect(201);
      await request(context.app.getHttpServer())
        .get(`/tickets/${ticket.id}`)
        .set(auth)
        .expect(200);
      const cleanup = context.app.get(AttachmentCleanupService, {
        strict: false,
      });
      await expect(cleanup.tick()).resolves.toBeUndefined();
    } finally {
      await context.close();
    }
  }, 60_000);
});
