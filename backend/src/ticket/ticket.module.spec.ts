import { getRepositoryToken } from '@nestjs/typeorm';
import { compileModule } from '../../test/utils/compile-module.js';
import { Account } from '../security/entities/account.entity.js';
import { Ticket } from './entities/ticket.entity.js';
import { TicketMessage } from './entities/ticket-message.entity.js';
import { TicketAttachment } from './entities/ticket-attachment.entity.js';
import { TicketStatusHistory } from './entities/ticket-status-history.entity.js';
import { TicketAssignmentHistory } from './entities/ticket-assignment-history.entity.js';
import { Company } from '../company/entities/company.entity.js';
import { User } from '../user/entities/user.entity.js';
import { Customer } from '../customer/entities/customer.entity.js';
import { Category } from '../category/entities/category.entity.js';
import { TicketModule } from './ticket.module.js';

describe('TicketModule', () => {
  it('bağımsız başlar ve repository kayıtlarını sağlar', async () => {
    const moduleRef = await compileModule(TicketModule, [
      Account,
      Company,
      User,
      Customer,
      Category,
    ]);

    for (const entity of [
      Ticket,
      TicketMessage,
      TicketAttachment,
      TicketStatusHistory,
      TicketAssignmentHistory,
    ]) {
      expect(
        moduleRef.get(getRepositoryToken(entity), { strict: false }),
      ).toBeDefined();
    }
    await moduleRef.close();
  });
});
