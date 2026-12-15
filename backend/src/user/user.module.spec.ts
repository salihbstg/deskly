import { getRepositoryToken } from '@nestjs/typeorm';
import { compileModule } from '../../test/utils/compile-module.js';
import { Account } from '../security/entities/account.entity.js';
import { User } from './entities/user.entity.js';
import { Company } from '../company/entities/company.entity.js';
import { UserModule } from './user.module.js';

describe('UserModule', () => {
  it('bağımsız başlar ve repository kayıtlarını sağlar', async () => {
    const moduleRef = await compileModule(UserModule, [Account, Company]);

    for (const entity of [User]) {
      expect(
        moduleRef.get(getRepositoryToken(entity), { strict: false }),
      ).toBeDefined();
    }
    await moduleRef.close();
  });
});
