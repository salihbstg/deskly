import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { paginate, PaginationQueryDto } from '../../common/pagination.js';
import { conflictOnDuplicate } from '../../common/unique-violation.js';
import { staffTransaction } from '../../security/staff-transaction.js';
import { CreateCustomerDto, UpdateCustomerDto } from '../dto/customer.dto.js';
import { BlockedEmail } from '../entities/blocked-email.entity.js';
import { Customer } from '../entities/customer.entity.js';
import { BlockedEmailService } from './blocked-email.service.js';
import { EmailChangeService } from './email-change.service.js';
import { ErrorCode } from '../../common/errors/error-code.js';

const DUPLICATE = 'Bu e-posta ile kayıtlı bir müşteri zaten var.';

const view = (c: Customer, isBlocked: boolean) => ({
  id: c.id,
  email: c.email,
  pendingEmail: c.pendingEmail,
  fullName: c.fullName,
  isActive: c.isActive,
  emailVerifiedAt: c.emailVerifiedAt,
  approvedAt: c.approvedAt,
  approvedById: c.approvedById,
  isBlocked,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

/** Her sorgu çağıranın JWT'sinden gelen companyId ile sınırlanır. */
@Injectable()
export class CustomerService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly blockedEmails: BlockedEmailService,
    private readonly emailChanges: EmailChangeService,
  ) {}

  /** Personelin oluşturduğu müşteri şirketçe tanımlanmış, yani onaylıdır. */
  async create(companyId: string, userId: string, dto: CreateCustomerDto) {
    const { id } = await this.write(companyId, userId, (manager) =>
      manager.save(Customer, {
        companyId,
        email: dto.email,
        fullName: dto.fullName,
        approvedAt: new Date(),
        approvedById: userId,
      }),
    ).catch(conflictOnDuplicate(DUPLICATE));
    return this.findOne(companyId, id);
  }

  async findAll(companyId: string, query: PaginationQueryDto) {
    const [customers, total] = await this.dataSource
      .getRepository(Customer)
      .findAndCount({
        where: { companyId },
        order: { createdAt: 'DESC', id: 'ASC' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
    const blocked = customers.length
      ? await this.dataSource.getRepository(BlockedEmail).findBy({
          companyId,
          email: In(customers.map((c) => c.email)),
        })
      : [];
    const emails = new Set(blocked.map((b) => b.email));
    return paginate(
      customers.map((c) => view(c, emails.has(c.email))),
      total,
      query,
    );
  }

  async findOne(companyId: string, id: string) {
    const manager = this.dataSource.manager;
    const customer = await this.find(manager, companyId, id);
    return view(customer, await this.isBlocked(manager, customer));
  }

  update(
    companyId: string,
    id: string,
    userId: string,
    dto: UpdateCustomerDto,
  ) {
    return this.write(companyId, userId, async (manager) => {
      const customer = await this.find(manager, companyId, id, true);
      const blocked = await this.isBlocked(manager, customer);
      if (dto.email !== undefined && dto.email !== customer.email) {
        // Aksi halde adres değiştirmek engeli aşardı.
        if (blocked) {
          throw new ConflictException(
            'Engelli müşterinin e-postası değişmez.',
            {
              errorCode: ErrorCode.CUSTOMER_BLOCKED,
            },
          );
        }
        await this.emailChanges.request(manager, customer, dto.email);
      } else if (dto.email !== undefined) {
        // Mevcut adresi göndermek bekleyen değişikliği iptal eder.
        await this.emailChanges.cancel(manager, customer);
      }
      if (dto.fullName !== undefined) customer.fullName = dto.fullName;
      return view(await manager.save(customer), blocked);
    }).catch(conflictOnDuplicate(DUPLICATE));
  }

  /** İlk onayın zamanı ve sahibi korunur. */
  approve(companyId: string, id: string, userId: string) {
    return this.write(companyId, userId, async (manager) => {
      const customer = await this.find(manager, companyId, id, true);
      if (!customer.approvedAt) {
        customer.approvedAt = new Date();
        customer.approvedById = userId;
        await manager.save(customer);
      }
      return view(customer, await this.isBlocked(manager, customer));
    });
  }

  revokeApproval(companyId: string, id: string, userId: string): Promise<void> {
    return this.write(companyId, userId, async (manager) => {
      await this.find(manager, companyId, id, true);
      await manager.update(
        Customer,
        { id, companyId },
        { approvedAt: null, approvedById: null },
      );
    });
  }

  /**
   * Müşteri üyeliğini yalnızca bu şirkette kapatır: portal oturumları hemen
   * düşer; hesap, diğer şirketler ve ticket'lar etkilenmez.
   */
  deactivate(companyId: string, id: string, userId: string): Promise<void> {
    return this.write(companyId, userId, async (manager) => {
      const customer = await this.find(manager, companyId, id, true);
      if (!customer.isActive) return;
      await this.emailChanges.cancel(manager, customer);
      customer.isActive = false;
      // Yeniden etkinleştirme eski oturumları diriltmesin.
      customer.sessionVersion += 1;
      await manager.save(customer);
    });
  }

  activate(companyId: string, id: string, userId: string) {
    return this.write(companyId, userId, async (manager) => {
      const customer = await this.find(manager, companyId, id, true);
      customer.isActive = true;
      await manager.save(customer);
      return view(customer, await this.isBlocked(manager, customer));
    });
  }

  block(companyId: string, id: string, userId: string) {
    return this.write(companyId, userId, async (manager) => {
      const customer = await this.find(manager, companyId, id, true);
      await this.blockedEmails.insert(
        manager,
        companyId,
        customer.email,
        userId,
      );
      return view(customer, true);
    });
  }

  unblock(companyId: string, id: string, userId: string): Promise<void> {
    return this.write(companyId, userId, async (manager) => {
      const { email } = await this.find(manager, companyId, id, true);
      await manager.delete(BlockedEmail, { companyId, email });
    });
  }

  private write<T>(
    companyId: string,
    userId: string,
    work: (manager: EntityManager) => Promise<T>,
  ) {
    return staffTransaction(this.dataSource, companyId, userId, work);
  }

  private async find(
    manager: EntityManager,
    companyId: string,
    id: string,
    lock = false,
  ) {
    const customer = await manager.findOne(Customer, {
      where: { id, companyId },
      ...(lock && { lock: { mode: 'pessimistic_write' as const } }),
    });
    if (!customer) throw new NotFoundException('Müşteri bulunamadı.');
    return customer;
  }

  private isBlocked(manager: EntityManager, { companyId, email }: Customer) {
    return manager.existsBy(BlockedEmail, { companyId, email });
  }
}
