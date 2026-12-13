import { getRepositoryToken } from '@nestjs/typeorm';
import { compileModule } from '../../test/utils/compile-module.js';
import { Customer } from './entities/customer.entity.js';
import { BlockedEmail } from './entities/blocked-email.entity.js';
import { Company } from '../company/entities/company.entity.js';
import { User } from '../user/entities/user.entity.js';
import { CustomerModule } from './customer.module.js';

describe('CustomerModule', () => {
  it('bağımsız başlar ve repository kayıtlarını sağlar', async () => {
    const moduleRef = await compileModule(CustomerModule, [Company, User]);

    for (const entity of [Customer, BlockedEmail]) {
      expect(
        moduleRef.get(getRepositoryToken(entity), { strict: false }),
      ).toBeDefined();
    }
    await moduleRef.close();
  });
});
