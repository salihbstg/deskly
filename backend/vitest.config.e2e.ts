import { realpathSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    // Windows'ta "c:\\" ile başlayan çalışma dizininde vi.mock uygulanmıyordu.
    root: realpathSync.native('./'),
    include: ['**/*.e2e-spec.ts'],
    // Geçici veritabanını kurmak/silmek yük altında 10 sn'yi aşabiliyor.
    hookTimeout: 60_000,
    // Paralel dosyalar aynı PostgreSQL'i paylaşır; migration testleri 5 sn'yi aşabiliyor.
    testTimeout: 30_000,
    // no-network ilk sırada: mock devreye girmese bile dış istek çıkamaz.
    setupFiles: [
      './test/utils/no-network.ts',
      './test/utils/fake-cloudinary.ts',
    ],
  },
});
