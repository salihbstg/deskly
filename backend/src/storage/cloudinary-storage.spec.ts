import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { BadRequestException } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { CloudinaryStorage, StorageError } from './cloudinary-storage.js';

const ENV: Record<string, string> = {
  STORAGE_ENV: 'test',
  STORAGE_INSTALLATION_ID: '22222222-2222-4222-8222-222222222222',
  CLOUDINARY_CLOUD_NAME: 'demo',
  CLOUDINARY_API_KEY: 'key',
  CLOUDINARY_API_SECRET: 'gizli-secret',
};
const storage = new CloudinaryStorage({
  get: (name: string) => ENV[name],
} as never);
const COMPANY = '11111111-1111-4111-8111-111111111111';

/** Gerçek SDK ile; imzalama yereldir, ağ çağrısı yapılmaz. */
describe('CloudinaryStorage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['application/pdf', 'raw', null],
    ['text/plain', 'raw', null],
    ['image/png', 'image', 'png'],
    ['image/jpeg', 'image', 'jpg'],
  ])('%s için imzalı, kısa ömürlü adres', async (mime, type, format) => {
    let url = new URL('http://x');
    vi.stubGlobal('fetch', (input: string) => {
      url = new URL(input);
      return Promise.resolve(new Response('veri'));
    });
    const key = storage.createKey(COMPANY, mime);
    expect(key.startsWith(`${type}/${storage.namespace}${COMPANY}/`)).toBe(
      true,
    );
    await storage.open(key);

    expect(url.host).toBe('api.cloudinary.com');
    expect(url.pathname).toBe(`/v1_1/demo/${type}/download`);
    const query = url.searchParams;
    expect(query.get('type')).toBe('authenticated');
    expect(query.get('format')).toBe(format);
    expect(query.get('attachment')).toBe('true');
    expect(query.get('public_id')).toBe(
      format
        ? key.slice(type.length + 1, -(format.length + 1))
        : key.slice(type.length + 1),
    );
    const ttl = Number(query.get('expires_at')) - Date.now() / 1000;
    expect(ttl).toBeGreaterThan(50);
    expect(ttl).toBeLessThanOrEqual(60);
    expect(query.get('signature')).toBeTruthy();
    expect(url.href).not.toContain('gizli-secret');
  });

  it('yabancı veya bozuk anahtar reddedilir', async () => {
    const key = storage.createKey(COMPANY, 'text/plain');
    for (const bad of [
      'raw/baska-proje/x.txt',
      key.replace('deskly/test/', 'deskly/production/'),
      `${key}/../x`,
    ]) {
      await expect(storage.remove(bad)).rejects.toThrow('anahtarı');
    }
  });

  it('başka kurulumun dosyası okunur ama silinemez', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('veri')));
    const own = storage.createKey(COMPANY, 'text/plain');
    for (const foreign of [
      own.replace(ENV.STORAGE_INSTALLATION_ID, COMPANY),
      own.replace(`${ENV.STORAGE_INSTALLATION_ID}/`, ''),
    ]) {
      await expect(storage.open(foreign)).resolves.not.toBeNull();
      await expect(storage.remove(foreign)).rejects.toThrow('anahtarı');
    }
  });

  it('hata secret taşımaz', () => {
    const error = new StorageError('destroy', 401);
    expect(`${error.name} ${error.message} ${error.stack}`).not.toContain(
      'gizli-secret',
    );
  });
});

/**
 * Gerçek SDK ile yüklemeler; yalnızca HTTP katmanı sahtedir, böylece
 * Cloudinary'ye gidecek multipart alanları ve dosya adı doğrulanır.
 */
describe('CloudinaryStorage yükleme', () => {
  const FILES = [
    ['application/pdf', 'raw', '.pdf'],
    ['text/plain', 'raw', '.txt'],
    ['image/png', 'image', ''],
    ['image/jpeg', 'image', ''],
  ];
  let dir: string;
  let temp: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'deskly-spec-'));
    // Multer'ın diske yazdığı adla aynı biçim.
    temp = join(dir, `${randomUUID()}.part`);
    await writeFile(temp, 'dosya içeriği');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await rm(dir, { recursive: true, force: true });
  });

  function wire(status = 200) {
    const sent: {
      path: string;
      body: string;
      field: (name: string) => string | undefined;
      filename: string;
    }[] = [];
    vi.spyOn(https, 'request').mockImplementation(((
      options: { path: string },
      respond: (response: Readable) => void,
    ) => {
      const chunks: Buffer[] = [];
      const request = new Writable({
        write(chunk: Buffer, _encoding, done) {
          chunks.push(Buffer.from(chunk));
          done();
        },
        final(done) {
          const body = Buffer.concat(chunks).toString();
          sent.push({
            path: options.path,
            body,
            field: (name) =>
              new RegExp(`name="${name}"\r\n\r\n(.*)\r\n`).exec(body)?.[1],
            filename: /name="file"; filename="([^"]*)"/.exec(body)![1],
          });
          const result =
            status === 200 ? {} : { error: { message: 'gizli-secret' } };
          respond(
            Object.assign(Readable.from([JSON.stringify(result)]), {
              statusCode: status,
            }),
          );
          done();
        },
      });
      return Object.assign(request, {
        setTimeout: () => request,
        abort: () => undefined,
      });
    }) as never);
    return sent;
  }

  const publicIdOf = (key: string, extension: string) => {
    const id = key.slice(key.indexOf('/') + 1);
    return extension ? id : id.replace(/\.(png|jpg)$/, '');
  };

  it.each(FILES)(
    '%s: public_id anahtarla aynı, .part gönderilmez',
    async (mime, type, extension) => {
      const sent = wire();
      const key = storage.createKey(COMPANY, mime);

      await storage.commit(temp, key);

      const [upload] = sent;
      const publicId = publicIdOf(key, extension);
      expect(sent).toHaveLength(1);
      expect(upload.path).toBe(`/v1_1/demo/${type}/upload`);
      expect(upload.field('public_id')).toBe(publicId);
      expect(upload.field('public_id')!.endsWith(extension)).toBe(true);
      expect(upload.field('type')).toBe('authenticated');
      expect(upload.field('overwrite')).toMatch(/^(0|false)$/);
      expect(upload.filename).toBe(publicId.split('/').pop());
      expect(extname(upload.filename)).toBe(extension);
      expect(upload.body).not.toContain('.part');
      expect(upload.body).toContain('dosya içeriği');
      await expect(readFile(temp, 'utf8')).resolves.toBe('dosya içeriği');
    },
  );

  it('sahiplik işareti .part olmadan yazılır ve sonraki turda tanınır', async () => {
    const sent = wire();
    const resources = vi
      .spyOn(cloudinary.api, 'resources')
      .mockResolvedValue({ resources: [] } as never);

    await expect(storage.claim('kimlik')).resolves.toBe(true);

    const [upload] = sent;
    const marker = upload.field('public_id')!;
    expect(marker.startsWith(`${storage.namespace}_owner/`)).toBe(true);
    expect(marker.endsWith('.txt')).toBe(true);
    expect(upload.filename).toBe(marker.split('/').pop());
    expect(upload.field('type')).toBe('authenticated');
    expect(upload.body).not.toContain('.part');

    resources.mockResolvedValue({
      resources: [{ public_id: marker }],
    } as never);
    await expect(storage.claim('kimlik')).resolves.toBe(true);
    await expect(storage.claim('başka')).resolves.toBe(false);
    expect(sent).toHaveLength(1);
  });

  it.each([
    [400, BadRequestException],
    [500, StorageError],
  ])(
    'yükleme %s ile reddedilirse hata secret taşımaz',
    async (status, type) => {
      wire(status);
      const key = storage.createKey(COMPANY, 'application/pdf');

      const error = await storage.commit(temp, key).catch((e: Error) => e);

      expect(error).toBeInstanceOf(type);
      expect((error as Error).message).not.toContain('gizli-secret');
      await expect(readFile(temp, 'utf8')).resolves.toBe('dosya içeriği');
    },
  );

  it('geçici dosya okunamazsa istek gönderilmez', async () => {
    const sent = wire();
    const key = storage.createKey(COMPANY, 'text/plain');

    await expect(storage.commit(join(dir, 'yok'), key)).rejects.toThrow(
      StorageError,
    );
    expect(sent).toHaveLength(0);
  });

  it.each(FILES)(
    '%s: yüklenen dosyaya aynı anahtarla erişilir ve silinir',
    async (mime, type) => {
      const sent = wire();
      const key = storage.createKey(COMPANY, mime);
      await storage.commit(temp, key);
      // Gerçek hesapta gözlenen kural: raw'da eksik uzantı ada eklenir.
      const id = sent[0].field('public_id')!;
      const suffix = extname(sent[0].filename);
      const stored = new Set([
        `${type}/${type === 'raw' && !id.endsWith(suffix) ? id + suffix : id}`,
      ]);
      const has = (publicId: string, options: { resource_type?: string }) =>
        stored.has(`${options.resource_type}/${publicId}`);
      vi.spyOn(cloudinary.api, 'resource').mockImplementation(((
        publicId: string,
        options: { resource_type: string },
      ) =>
        has(publicId, options)
          ? Promise.resolve({})
          : Promise.reject({ error: { http_code: 404 } })) as never);
      vi.spyOn(cloudinary.uploader, 'destroy').mockImplementation(((
        publicId: string,
        options: { resource_type: string },
      ) => {
        const found = stored.delete(`${options.resource_type}/${publicId}`);
        return Promise.resolve({ result: found ? 'ok' : 'not found' });
      }) as never);
      vi.stubGlobal('fetch', (input: string) => {
        const url = new URL(input);
        const found = has(url.searchParams.get('public_id')!, {
          resource_type: url.pathname.split('/')[3],
        });
        return Promise.resolve(
          new Response(found ? 'veri' : null, { status: found ? 200 : 404 }),
        );
      });

      await expect(storage.exists(key)).resolves.toBe(true);
      await expect(storage.open(key)).resolves.not.toBeNull();
      await storage.remove(key);
      expect(stored.size).toBe(0);
      await expect(storage.exists(key)).resolves.toBe(false);
    },
  );
});
