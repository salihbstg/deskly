import { getRepositoryToken } from '@nestjs/typeorm';
import { compileModule } from '../../test/utils/compile-module.js';
import { Account } from '../security/entities/account.entity.js';
import { EmailNotification } from './entities/email-notification.entity.js';
import { EmailVerification } from './entities/email-verification.entity.js';
import { Company } from '../company/entities/company.entity.js';
import { User } from '../user/entities/user.entity.js';
import { Customer } from '../customer/entities/customer.entity.js';
import { Category } from '../category/entities/category.entity.js';
import { Ticket } from '../ticket/entities/ticket.entity.js';
import { EmailModule } from './email.module.js';

describe('EmailModule', () => {
  it('bağımsız başlar ve repository kayıtlarını sağlar', async () => {
    const moduleRef = await compileModule(EmailModule, [
      Account,
      Company,
      User,
      Customer,
      Category,
      Ticket,
    ]);

    for (const entity of [EmailNotification, EmailVerification]) {
      expect(
        moduleRef.get(getRepositoryToken(entity), { strict: false }),
      ).toBeDefined();
    }
    await moduleRef.close();
  });
});
