import { loadTelemetry } from './telemetry.js';

const observe = vi.hoisted(() => ({
  loaded: vi.fn(),
  create: vi.fn(),
  forRoot: vi.fn((options: object) => ({ module: class {}, options })),
}));
vi.mock('@nestjs/observe', () => {
  observe.loaded();
  return {
    createObserveModule: (options: object) => {
      observe.create(options);
      return {
        ObserveModule: { forRoot: observe.forRoot },
        ObserveInstrument: { marker: true },
      };
    },
  };
});

describe('loadTelemetry', () => {
  const keys = { OBSERVE_APP_KEY: 'k', OBSERVE_APP_SECRET: 's' };

  it('varsayılan kapalı: paket içe aktarılmaz', async () => {
    for (const env of [{}, keys, { ...keys, OBSERVE_ENABLED: 'false' }]) {
      expect(await loadTelemetry(env)).toEqual({
        imports: [],
        instrument: undefined,
      });
    }
    expect(observe.loaded).not.toHaveBeenCalled();
    expect(observe.create).not.toHaveBeenCalled();
  });

  it('açıkken anahtar eksik veya yer tutucuysa hata verir', async () => {
    for (const env of [
      {},
      { ...keys, OBSERVE_APP_SECRET: '' },
      { ...keys, OBSERVE_APP_KEY: 'YOUR_APP_KEY' },
    ]) {
      await expect(
        loadTelemetry({ ...env, OBSERVE_ENABLED: 'true' }),
      ).rejects.toThrow('OBSERVE_APP_KEY');
    }
  });

  it('açıkken hassas veri taşıyabilecek kaynaklar kapalı yüklenir', async () => {
    const result = await loadTelemetry({ ...keys, OBSERVE_ENABLED: 'true' });
    expect(result.imports).toHaveLength(1);
    expect(result.instrument).toEqual({ marker: true });
    expect(observe.create).toHaveBeenCalledWith({ sourceContext: false });
    expect(observe.forRoot).toHaveBeenCalledWith(
      expect.objectContaining({
        appKey: 'k',
        forwardLogs: false,
        outgoing: false,
        http: { capture: false },
      }),
    );
  });
});
