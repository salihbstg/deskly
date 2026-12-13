import { Type } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { DataSource, DataSourceOptions, EntitySchema } from 'typeorm';

/**
 * Bir feature modülünü veritabanına bağlanmadan ayağa kaldırır.
 * Modülün kendi entity'leri forFeature kaydından (autoLoadEntities) gelir;
 * externalEntities yalnızca foreign key ile başvurulan diğer entity'lerdir.
 */
export async function compileModule(
  featureModule: Type,
  externalEntities: Array<Type | EntitySchema> = [],
) {
  return Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      TypeOrmModule.forRootAsync({
        useFactory: () => ({
          type: 'postgres' as const,
          entities: externalEntities,
          autoLoadEntities: true,
          manualInitialization: true,
          // Eksik metadata testte hemen hata versin.
          retryAttempts: 0,
        }),
        dataSourceFactory: async (options) => {
          const dataSource = new DataSource(options as DataSourceOptions);
          // Bağlantı kurmadan entity metadata'sını (FK hedefleri dahil) doğrular.
          await dataSource['buildMetadatas']();
          return dataSource;
        },
      }),
      featureModule,
    ],
  }).compile();
}
