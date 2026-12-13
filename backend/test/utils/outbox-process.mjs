// Ayrı bir Node sürecinde gerçek OutboxWorker'ı çalıştırır. E-posta taşıyıcısı
// sahtedir (Resend hiç yüklenmez); komutlar ve teslimler IPC ile taşınır.
// TypeScript kaynakları, testlerde olduğu gibi Vite ile yüklenir.
import { globSync } from 'node:fs';
import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
const load = (file) => vite.ssrLoadModule(`/${file.replaceAll('\\', '/')}`);

// Ticket'ın foreign key tanımları diğer entity'leri de gerektirir.
const modules = await Promise.all(globSync('src/**/*.entity.ts').map(load));
const entities = modules.flatMap((module) => Object.values(module));
const { OutboxWorker } = await load('src/email/services/outbox.worker.ts');
const dataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities,
});
await dataSource.initialize();

let hold = false;
let release;
const transport = {
  async send(message, key) {
    const mail = { to: message.to, subject: message.subject, key };
    if (hold) {
      hold = false;
      const failed = new Promise((resolve) => (release = resolve));
      process.send({ event: 'sending', ...mail });
      if (await failed) throw new Error('sağlayıcı yanıt vermedi');
    } else {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    process.send({ event: 'delivered', ...mail });
  },
};
// Token taşımayan bildirimlerde TokenService kullanılmaz.
const worker = new OutboxWorker(
  dataSource,
  null,
  { get: () => undefined },
  transport,
);

process.on('message', async (command) => {
  if (command.cmd === 'release') return release(command.fail);
  hold = Boolean(command.hold);
  try {
    for (let i = 0; i < (command.rounds ?? 1); i++) await worker.processDue();
    process.send({ event: 'done' });
  } catch (error) {
    process.send({ event: 'error', message: error.message });
  }
});
process.on('disconnect', () => process.exit(0));
process.send({ event: 'ready' });
