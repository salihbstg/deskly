import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { paginate, PaginationQueryDto } from '../../common/pagination.js';
import { staffTransaction } from '../../security/staff-transaction.js';
import { BlockedEmail } from '../entities/blocked-email.entity.js';
import { ErrorCode } from '../../common/errors/error-code.js';

/** Engelleme e-posta bazındadır; misafirleri de kapsar, ticket'lara dokunmaz. */
@Injectable()
export class BlockedEmailService {
  constructor(private readonly dataSource: DataSource) {}

  block(companyId: string, email: string, userId: string) {
    return staffTransaction(this.dataSource, companyId, userId, (manager) =>
      this.insert(manager, companyId, email, userId),
    );
  }

  /** Çağıranın transaction'ında yazar. Zaten engelliyse mevcut kaydı döndürür. */
  async insert(
    manager: EntityManager,
    companyId: string,
    email: string,
    blockedById: string,
  ) {
    await manager
      .createQueryBuilder()
      .insert()
      .into(BlockedEmail)
      .values({ companyId, email, blockedById })
      .orIgnore()
      .execute();
    return manager.findOneByOrFail(BlockedEmail, { companyId, email });
  }

  async findAll(companyId: string, query: PaginationQueryDto) {
    const [data, total] = await this.dataSource
      .getRepository(BlockedEmail)
      .findAndCount({
        where: { companyId },
        order: { createdAt: 'DESC', id: 'ASC' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
    return paginate(data, total, query);
  }

  remove(companyId: string, id: string, userId: string): Promise<void> {
    return staffTransaction(
      this.dataSource,
      companyId,
      userId,
      async (manager) => {
        const { affected } = await manager.delete(BlockedEmail, {
          id,
          companyId,
        });
        if (!affected) throw new NotFoundException('Engel kaydı bulunamadı.');
      },
    );
  }

  /**
   * Müşteri mesajı ve yeni ticket yazan transaction'lar bunu çağırmalıdır
   * (ticket aşaması).
   */
  async assertNotBlocked(
    manager: EntityManager,
    companyId: string,
    ...emails: string[]
  ): Promise<void> {
    const blocked = await manager.existsBy(
      BlockedEmail,
      emails.map((email) => ({ companyId, email })),
    );
    if (blocked)
      throw new ForbiddenException('Bu adres engellenmiştir.', {
        errorCode: ErrorCode.CUSTOMER_BLOCKED,
      });
  }
}
