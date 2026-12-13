import { Controller, Get } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Company } from '../../company/entities/company.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import type { AuthContext } from '../auth.types.js';
import {
  CurrentAuth,
  Requesters,
  Roles,
} from '../decorators/auth.decorators.js';

@Controller('me')
export class MeController {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Kimlik yalnızca doğrulanmış oturumdan gelir; pasif hesap ve şirket
   * AuthGuard'da elenmiştir. Alanlar tek tek seçilir.
   */
  @Get()
  @Roles(UserRole.FOUNDER, UserRole.EMPLOYEE)
  @Requesters()
  async me(@CurrentAuth() auth: AuthContext) {
    const { manager } = this.dataSource;
    const { companyId } = auth;
    const { name: companyName } = await manager.findOneByOrFail(Company, {
      id: companyId,
    });

    // Misafirin hesabı yoktur; yalnızca ticket kapsamı döner.
    if (auth.type === 'guest') {
      return {
        type: 'GUEST' as const,
        companyId,
        companyName,
        ticketId: auth.ticketId,
      };
    }

    const where = { id: auth.id, companyId };
    if (auth.type === 'customer') {
      const { email, fullName } = await manager.findOneByOrFail(
        Customer,
        where,
      );
      return {
        type: 'CUSTOMER' as const,
        customerId: auth.id,
        companyId,
        companyName,
        email,
        fullName,
      };
    }

    const { email, fullName } = await manager.findOneByOrFail(User, where);
    return {
      type: 'STAFF' as const,
      userId: auth.id,
      role: auth.role,
      companyId,
      companyName,
      email,
      fullName,
    };
  }
}
