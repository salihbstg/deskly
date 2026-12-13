import { getRepositoryToken } from '@nestjs/typeorm';
import { compileModule } from '../../test/utils/compile-module.js';
import { Category } from './entities/category.entity.js';
import { Company } from '../company/entities/company.entity.js';
import { CategoryModule } from './category.module.js';

describe('CategoryModule', () => {
  it('bağımsız başlar ve repository kayıtlarını sağlar', async () => {
    const moduleRef = await compileModule(CategoryModule, [Company]);

    for (const entity of [Category]) {
      expect(
        moduleRef.get(getRepositoryToken(entity), { strict: false }),
      ).toBeDefined();
    }
    await moduleRef.close();
  });
});
