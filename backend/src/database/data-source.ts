import { fileURLToPath } from 'node:url';
import { DataSource } from 'typeorm';
import 'dotenv/config';

// TypeORM CLI'ın veri kaynağı. Hem src'den (.ts) hem dist'ten (.js) kullanılır;
// yollar bu dosyanın konumuna göre çözülür.
const root = fileURLToPath(new URL('..', import.meta.url)).replaceAll(
  '\\',
  '/',
);
const extension = import.meta.url.endsWith('.ts') ? 'ts' : 'js';

export default new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL,
  entities: [`${root}**/*.entity.${extension}`],
  migrations: [`${root}database/migrations/*.${extension}`],
  synchronize: false,
});
