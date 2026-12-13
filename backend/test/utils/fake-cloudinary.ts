import { extname } from 'node:path';

/** Bellek içi Cloudinary: E2E testleri gerçek hesaba hiç bağlanmaz. */
interface Asset {
  data: Buffer;
  created_at: Date;
}
interface Options {
  cloud_name: string;
  public_id: string;
  filename: string;
  resource_type: string;
  type: string;
  prefix: string;
  max_results: number;
}

export const fakeCloud = {
  /** `{resource_type}/{public_id}` -> asset. Yalnızca "test-cloud" hesabında. */
  assets: new Map<string, Asset>(),
  uploads: [] as Options[],
  downloads: [] as any[],
  fail: {} as { upload?: number; destroy?: number; admin?: number },
  /** Yükleme sırasında çalışır (gecikme ve kilit denetimi için). */
  onUpload: undefined as undefined | (() => Promise<void>),
};

/** Gerçek hesapta gözlenen davranış: raw dosyada eksik uzantı ada eklenir. */
const storedId = ({ public_id, filename, resource_type }: Options) => {
  const extension = extname(filename);
  return resource_type === 'raw' && !public_id.endsWith(extension)
    ? public_id + extension
    : public_id;
};

const HOST = 'https://cloudinary.invalid/';
const error = (http_code: number) => ({
  error: { http_code, message: 'sahte' },
  request_options: { auth: 'test-key:test-secret' },
});
const assetsOf = (cloud: string) =>
  cloud === 'test-cloud' ? fakeCloud.assets : new Map<string, Asset>();

vi.mock('cloudinary', () => ({
  v2: {
    config: () => undefined,
    uploader: {
      upload_stream: (
        options: Options,
        done: (error?: object, result?: object) => void,
      ) => ({
        end: async (data: Buffer) => {
          if (fakeCloud.fail.upload) {
            return done(error(fakeCloud.fail.upload).error);
          }
          await fakeCloud.onUpload?.();
          fakeCloud.uploads.push(options);
          assetsOf(options.cloud_name).set(
            `${options.resource_type}/${storedId(options)}`,
            { data, created_at: new Date() },
          );
          done(undefined, {});
        },
      }),
      destroy: async (id: string, options: Options) => {
        if (fakeCloud.fail.destroy) throw error(fakeCloud.fail.destroy);
        const found = assetsOf(options.cloud_name).delete(
          `${options.resource_type}/${id}`,
        );
        return { result: found ? 'ok' : 'not found' };
      },
    },
    api: {
      resources: async (options: Options) => {
        if (fakeCloud.fail.admin) throw error(fakeCloud.fail.admin);
        const start = `${options.resource_type}/`;
        const resources = [...assetsOf(options.cloud_name)]
          .filter(([key]) => key.startsWith(start + options.prefix))
          .slice(0, options.max_results)
          .map(([key, asset]) => ({
            public_id: key.slice(start.length),
            format:
              options.resource_type !== 'image'
                ? undefined
                : asset.data[0] === 0xff
                  ? 'jpg'
                  : 'png',
            created_at: asset.created_at.toISOString(),
          }));
        return { resources };
      },
      resource: async (id: string, options: Options) => {
        if (fakeCloud.fail.admin) throw error(fakeCloud.fail.admin);
        const key = `${options.resource_type}/${id}`;
        if (!assetsOf(options.cloud_name).has(key)) throw error(404);
        return {};
      },
    },
    utils: {
      private_download_url: (
        public_id: string,
        format: string,
        options: object,
      ) => {
        fakeCloud.downloads.push({ ...options, public_id, format });
        const { resource_type } = options as Options;
        return HOST + encodeURIComponent(`${resource_type}/${public_id}`);
      },
    },
  },
}));

const realFetch = globalThis.fetch;
vi.stubGlobal('fetch', (input: string, init?: RequestInit) => {
  if (!String(input).startsWith(HOST)) return realFetch(input, init);
  const asset = fakeCloud.assets.get(
    decodeURIComponent(input.slice(HOST.length)),
  );
  return Promise.resolve(
    asset
      ? new Response(new Uint8Array(asset.data), {
          headers: { 'content-length': String(asset.data.length) },
        })
      : new Response(null, { status: 404 }),
  );
});
