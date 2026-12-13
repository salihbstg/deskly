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
