import { ConflictException, ForbiddenException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Company } from '../company/entities/company.entity.js';
import { User } from '../user/entities/user.entity.js';
import { UserRole } from '../user/enums/user-role.enum.js';
import { ErrorCode } from '../common/errors/error-code.js';

/**
 * Personel yazma işlemleri için transaction. Guard yetkiyi transaction dışında
 * okuduğu için, şirket satırı kilitlendikten sonra yeniden doğrulanır. Personel
 * ve şirket değişiklikleri de aynı satırı önce kilitler (ortak kilit sırası).
 */
export function staffTransaction<T>(
  dataSource: DataSource,
  companyId: string,
  actorId: string,
  work: (manager: EntityManager) => Promise<T>,
  role?: UserRole,
): Promise<T> {
  return dataSource.transaction(async (manager) => {
    const company = await manager.findOne(Company, {
      where: { id: companyId },
      lock: { mode: 'for_no_key_update' },
    });
    const activeStaff = await manager.existsBy(User, {
      id: actorId,
      companyId,
      isActive: true,
      ...(role && { role }),
    });
    if (!activeStaff) throw new ForbiddenException();
    if (!company?.isActive)
      throw new ConflictException('Şirket pasif.', {
        errorCode: ErrorCode.COMPANY_INACTIVE,
      });
    return work(manager);
  });
}
