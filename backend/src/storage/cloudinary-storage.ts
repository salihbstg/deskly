import { createHash, randomUUID } from 'node:crypto';
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream } from 'node:stream/web';
import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { v2 as cloudinary } from 'cloudinary';
import { FileStorage, StoredFile } from './file-storage.js';
import { ErrorCode } from '../common/errors/error-code.js';

type ResourceType = 'image' | 'raw';

const EXTENSIONS: Record<string, [ResourceType, string]> = {
  'image/png': ['image', 'png'],
  'image/jpeg': ['image', 'jpg'],
  'application/pdf': ['raw', 'pdf'],
  'text/plain': ['raw', 'txt'],
};
const RESOURCE_TYPES: ResourceType[] = ['image', 'raw'];
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PATH = `${UUID}/\\d{4}/\\d{2}/${UUID}`;
export const STORAGE_ENV_PATTERN = /^[a-z0-9-]+$/;
export const INSTALLATION_ID_PATTERN = new RegExp(`^${UUID}$`);
/** Kimliksiz kurulumun yazdığı yer; burada depo temizliği yapılmaz. */
const UNASSIGNED = 'unassigned';
const SEGMENT = `(?:(?:${UUID}|${UNASSIGNED})/)?`;
const TEMP_NAME = new RegExp(`^${UUID}\\.part$`);
/** İmzalı indirme adresi yalnızca sunucuda, hemen kullanılır. */
export const URL_TTL_SECONDS = 60;
const UPLOAD_TIMEOUT = 60_000;

const httpCode = (error: unknown): number | undefined => {
  const e = error as { http_code?: number; error?: { http_code?: number } };
  return e?.error?.http_code ?? e?.http_code;
};

/**
 * SDK hata nesneleri API anahtarı ve secret'ı taşıyabilir
 * (request_options.auth); bu yüzden hiçbiri dışarı aktarılmaz.
 */
export class StorageError extends Error {
  constructor(operation: string, code?: number) {
    super(`Cloudinary ${operation} başarısız (${code ?? 'bağlantı'}).`);
    this.name = `StorageError(${operation}, ${code ?? 'bağlantı'})`;
  }
}

const call = async <T>(operation: string, work: () => Promise<T>) => {
  try {
    return await work();
  } catch (error) {
    throw new StorageError(operation, httpCode(error));
  }
};

/**
 * Anahtar `{resource_type}/{public_id}` biçimindedir. Görsellerde uzantı
 * public_id'ye dahil değildir (format olarak geçilir), raw dosyalarda dahildir.
 */
@Injectable()
export class CloudinaryStorage extends FileStorage implements OnModuleInit {
  constructor(private readonly config: ConfigService) {
    super();
    cloudinary.config({ hide_sensitive: true });
  }

  private get environment(): string {
    const name =
      this.config.get<string>('STORAGE_ENV') ??
      this.config.get<string>('NODE_ENV') ??
      'development';
    if (!STORAGE_ENV_PATTERN.test(name)) {
      throw new Error('STORAGE_ENV yalnızca a-z, 0-9 ve - içerebilir.');
    }
    return name;
  }

  /** Yalnızca bu ortamın asset'leri okunur. */
  private get prefix(): string {
    return `deskly/${this.environment}/`;
  }

  get installationId(): string | null {
    const id = this.config
      .get<string>('STORAGE_INSTALLATION_ID')
      ?.trim()
      .toLowerCase();
    return id && INSTALLATION_ID_PATTERN.test(id) ? id : null;
  }

  /** Yazma ve silme yalnızca bu kurulumun klasöründedir. */
  get namespace(): string {
    return `${this.prefix}${this.installationId ?? UNASSIGNED}/`;
  }

  private get credentials() {
    const read = (name: string) => {
      const value = this.config.get<string>(name);
      if (!value) throw new Error(`${name} tanımlı değil.`);
      return value;
    };
    return {
      cloud_name: read('CLOUDINARY_CLOUD_NAME'),
      api_key: read('CLOUDINARY_API_KEY'),
      api_secret: read('CLOUDINARY_API_SECRET'),
      secure: true,
    };
  }

  get tempDir(): string {
    const dir =
      this.config.get<string>('UPLOAD_TMP_DIR') ||
      join(tmpdir(), `deskly-uploads-${this.environment}`);
    if (!isAbsolute(dir)) {
      throw new Error('UPLOAD_TMP_DIR mutlak bir yol olmalıdır.');
    }
    return resolve(dir);
  }

  async onModuleInit(): Promise<void> {
    // Eksik yapılandırmada uygulama açılmaz.
    if (!this.credentials.api_secret) return;
    await mkdir(this.tempDir, { recursive: true });
    if (!this.installationId) {
      new Logger(CloudinaryStorage.name).warn(
        'STORAGE_INSTALLATION_ID tanımlı veya geçerli değil; depo temizliği yapılmayacak.',
      );
    }
  }

  createKey(companyId: string, mimeType: string): string {
    const [resourceType, extension] = EXTENSIONS[mimeType];
    const now = new Date();
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    return `${resourceType}/${this.namespace}${companyId}/${now.getUTCFullYear()}/${month}/${randomUUID()}.${extension}`;
  }

  async commit(tempPath: string, key: string): Promise<void> {
    const { resourceType, publicId } = this.owned(key);
    try {
      await this.upload(tempPath, resourceType, publicId, UPLOAD_TIMEOUT);
    } catch (error) {
      if (httpCode(error) === 400) {
        throw new BadRequestException('Dosya depolama tarafından reddedildi.', {
          errorCode: ErrorCode.UNSUPPORTED_FILE_TYPE,
        });
      }
      throw new StorageError('upload', httpCode(error));
    }
  }

  async remove(key: string): Promise<void> {
    const { resourceType, publicId } = this.owned(key);
    const { result } = await call(
      'destroy',
      () =>
        cloudinary.uploader.destroy(publicId, {
          ...this.credentials,
          resource_type: resourceType,
          type: 'authenticated',
          invalidate: true,
        }) as Promise<{ result: string }>,
    );
    // "not found": zaten silinmiş.
    if (result !== 'ok' && result !== 'not found') {
      throw new StorageError('destroy');
    }
  }

  async exists(key: string): Promise<boolean> {
    const { resourceType, publicId } = this.parse(key);
    return this.has(resourceType, publicId);
  }

  async open(key: string) {
    const { resourceType, publicId, format } = this.parse(key);
    const url = cloudinary.utils.private_download_url(publicId, format, {
      ...this.credentials,
      resource_type: resourceType,
      type: 'authenticated',
      attachment: true,
      expires_at: Math.floor(Date.now() / 1000) + URL_TTL_SECONDS,
    });
    // Hata mesajları imzalı adresi içerebileceği için aktarılmaz.
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5 * 60_000),
    }).catch(() => null);
    if (response?.status === 404) return null;
    if (!response?.ok || !response.body) {
      await response?.body?.cancel();
      throw new ServiceUnavailableException('Dosya şu anda alınamıyor.', {
        errorCode: ErrorCode.STORAGE_UNAVAILABLE,
      });
    }
    const length = response.headers.get('content-length');
    return {
      stream: Readable.fromWeb(response.body as ReadableStream),
      size: length ? Number(length) : undefined,
    };
  }

  /** Listeleme yarıda kalırsa hata fırlatır; kısmi sonuç dönmez. */
  async list(): Promise<StoredFile[]> {
    const files: StoredFile[] = [];
    for (const resourceType of RESOURCE_TYPES) {
      let cursor: string | undefined;
      do {
        const page = await this.page(resourceType, this.namespace, 500, cursor);
        for (const asset of page.resources) {
          const key =
            resourceType === 'image'
              ? `image/${asset.public_id}.${asset.format}`
              : `raw/${asset.public_id}`;
          if (this.match(key)?.publicId.startsWith(this.namespace)) {
            files.push({ key, modifiedAt: new Date(asset.created_at) });
          }
        }
        cursor = page.next_cursor;
      } while (cursor);
    }
    return files;
  }

  async listTemp() {
    const files: { path: string; modifiedAt: Date }[] = [];
    for (const name of await readdir(this.tempDir)) {
      if (!TEMP_NAME.test(name)) continue;
      const path = join(this.tempDir, name);
      try {
        const stats = await lstat(path);
        if (stats.isFile()) files.push({ path, modifiedAt: stats.mtime });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return files;
  }

  async removeTemp(path: string): Promise<void> {
    const local = relative(this.tempDir, resolve(path));
    if (!local || local.startsWith('..') || local.includes(sep)) {
      throw new Error('Geçici dizin dışında silme reddedildi.');
    }
    await rm(path, { force: true });
  }

  async claim(identity: string): Promise<boolean> {
    if (!this.installationId) return false;
    const marker = this.marker(identity);
    const { resources } = await this.page('raw', `${this.namespace}_owner/`, 2);
    if (resources.length) {
      return resources.length === 1 && resources[0].public_id === marker;
    }
    await mkdir(this.tempDir, { recursive: true });
    const file = join(this.tempDir, `${randomUUID()}.part`);
    await writeFile(file, identity);
    try {
      await call('upload', () => this.upload(file, 'raw', marker));
    } finally {
      await rm(file, { force: true });
    }
    return true;
  }

  /**
   * Cloudinary, raw dosyalarda gönderilen dosya adının uzantısı public_id'de
   * yoksa onu ekler (`x.pdf` + `y.part` → `x.pdf.part`). SDK'nın yoldan
   * yüklemesi yerel adı kullandığından, ad `filename` ile verilebilen akışla
   * yüklenir.
   */
  private async upload(
    path: string,
    resourceType: ResourceType,
    publicId: string,
    timeout?: number,
  ): Promise<void> {
    const data = await readFile(path);
    await new Promise<void>((resolve, reject) => {
      const options = {
        ...this.credentials,
        public_id: publicId,
        filename: publicId.slice(publicId.lastIndexOf('/') + 1),
        resource_type: resourceType,
        type: 'authenticated' as const,
        overwrite: false,
        timeout,
        // Açık kalırsa SDK akışta kimsenin dinlemediği bir promise'i reddeder.
        disable_promises: true,
      };
      cloudinary.uploader
        .upload_stream(options, (error, result) => {
          if (error || !result) reject(error as Error);
          else resolve();
        })
        .end(data);
    });
  }

  private marker(identity: string): string {
    const hash = createHash('sha256').update(identity).digest('hex');
    return `${this.namespace}_owner/${hash}.txt`;
  }

  private async has(resourceType: ResourceType, publicId: string) {
    try {
      await cloudinary.api.resource(publicId, {
        ...this.credentials,
        resource_type: resourceType,
        type: 'authenticated',
      });
      return true;
    } catch (error) {
      if (httpCode(error) === 404) return false;
      throw new StorageError('resource', httpCode(error));
    }
  }

  private page(
    resourceType: ResourceType,
    prefix: string,
    max: number,
    cursor?: string,
  ): Promise<{
    resources: { public_id: string; format?: string; created_at: string }[];
    next_cursor?: string;
  }> {
    return call(
      'resources',
      () =>
        cloudinary.api.resources({
          ...this.credentials,
          resource_type: resourceType,
          type: 'authenticated',
          prefix,
          max_results: max,
          next_cursor: cursor,
        }) as ReturnType<CloudinaryStorage['page']>,
    );
  }

  private match(key: string) {
    const image = new RegExp(
      `^image/(${this.prefix}${SEGMENT}${PATH})\\.(png|jpg)$`,
    ).exec(key);
    if (image) {
      return {
        resourceType: 'image' as const,
        publicId: image[1],
        format: image[2],
      };
    }
    const raw = new RegExp(
      `^raw/(${this.prefix}${SEGMENT}${PATH}\\.(pdf|txt))$`,
    ).exec(key);
    return raw
      ? { resourceType: 'raw' as const, publicId: raw[1], format: '' }
      : null;
  }

  /** Başka kurulumun dosyası okunabilir ama yazılamaz ve silinemez. */
  private owned(key: string) {
    const parsed = this.parse(key);
    if (!parsed.publicId.startsWith(this.namespace)) {
      throw new Error('Geçersiz depolama anahtarı.');
    }
    return parsed;
  }

  private parse(key: string) {
    const parsed = this.match(key);
    if (!parsed) throw new Error('Geçersiz depolama anahtarı.');
    return parsed;
  }
}
