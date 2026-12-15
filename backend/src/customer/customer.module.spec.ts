import { getRepositoryToken } from '@nestjs/typeorm';
import { compileModule } from '../../test/utils/compile-module.js';
import { Account } from '../security/entities/account.entity.js';
import { Customer } from './entities/customer.entity.js';
import { BlockedEmail } from './entities/blocked-email.entity.js';
import { Company } from '../company/entities/company.entity.js';
import { User } from '../user/entities/user.entity.js';
import { Ticket } from '../ticket/entities/ticket.entity.js';
import { Category } from '../category/entities/category.entity.js';
import { CustomerModule } from './customer.module.js';

describe('CustomerModule', () => {
  it('bağımsız başlar ve repository kayıtlarını sağlar', async () => {
    // Ticket ve Category, e-posta kayıtlarının foreign key hedefleridir.
    const moduleRef = await compileModule(CustomerModule, [
      Account,
      Company,
      User,
      Ticket,
      Category,
    ]);

    for (const entity of [Customer, BlockedEmail]) {
      expect(
        moduleRef.get(getRepositoryToken(entity), { strict: false }),
      ).toBeDefined();
    }
    await moduleRef.close();
  });
});
