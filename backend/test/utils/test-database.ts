/// <reference types="vite/client" />
import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { DataSource, MigrationInterface } from 'typeorm';

type ClassType = new () => unknown;

const classesOf = (modules: Record<string, unknown>) =>
  Object.values(modules).flatMap((m) =>
    Object.values(m as Record<string, ClassType>),
  );

const migrations = classesOf(
  import.meta.glob('../../src/database/migrations/*.ts', { eager: true }),
) as Array<new () => MigrationInterface>;

const entities = classesOf(
  import.meta.glob('../../src/**/*.entity.ts', { eager: true }),
);

/**
 * Geçici bir PostgreSQL veritabanı oluşturup tüm migration'ları uygular.
 * DATABASE_URL yalnızca sunucu bağlantısı için kullanılır; mevcut veritabanına
 * yazılmaz.
 */
export async function createTestDatabase(withEntities = false) {
  const url = new URL(process.env.DATABASE_URL!);
  const admin = new DataSource({ type: 'postgres', url: url.href });
  await admin.initialize();
  const name = `deskly_test_${randomBytes(6).toString('hex')}`;
  await admin.query(`CREATE DATABASE ${name}`);
  url.pathname = `/${name}`;

  const dataSource = new DataSource({
    type: 'postgres',
    url: url.href,
    migrations,
    entities: withEntities ? entities : [],
  });
  await dataSource.initialize();
  await dataSource.runMigrations();

  return {
    url: url.href,
    dataSource,
    async drop() {
      await dataSource.destroy();
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      await admin.destroy();
    },
  };
}
