import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { paginate, PaginationQueryDto } from '../../common/pagination.js';
import { conflictOnDuplicate } from '../../common/unique-violation.js';
import { revokeStaffSessions } from '../../security/session-revocation.js';
import { staffTransaction } from '../../security/staff-transaction.js';
import { TicketAssignmentService } from '../../ticket/services/ticket-assignment.service.js';
import { CreateUserDto, UpdateUserDto } from '../dto/user.dto.js';
import { User } from '../entities/user.entity.js';
import { UserRole } from '../enums/user-role.enum.js';
import { ErrorCode } from '../../common/errors/error-code.js';

const DUPLICATE = 'Bu e-posta şirkette zaten kayıtlı.';

const view = (u: User) => ({
  id: u.id,
  email: u.email,
  fullName: u.fullName,
  role: u.role,
  isActive: u.isActive,
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});

/** Her sorgu çağıranın JWT'sinden gelen companyId ile sınırlanır. */
@Injectable()
export class UserService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly assignments: TicketAssignmentService,
  ) {}

  create(companyId: string, actorId: string, dto: CreateUserDto) {
    return this.locked(companyId, actorId, async (manager) => {
      const user = await manager.save(User, {
        companyId,
        email: dto.email,
        fullName: dto.fullName,
        role: dto.role ?? UserRole.EMPLOYEE,
      });
      if (user.role === UserRole.EMPLOYEE) {
        await this.assignments.drainUnassigned(manager, companyId);
      }
      return view(await this.find(manager, companyId, user.id));
    }).catch(conflictOnDuplicate(DUPLICATE));
  }

  /** Atama hedefleri: aktif Employee'ler, yalnızca kimlik ve ad. */
  async findAssignable(companyId: string, query: PaginationQueryDto) {
    const [users, total] = await this.dataSource
      .getRepository(User)
      .findAndCount({
        select: { id: true, fullName: true },
        where: { companyId, role: UserRole.EMPLOYEE, isActive: true },
        order: { fullName: 'ASC', id: 'ASC' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
    return paginate(
      users.map(({ id, fullName }) => ({ id, fullName })),
      total,
      query,
    );
  }

  async findAll(companyId: string, query: PaginationQueryDto) {
    const [users, total] = await this.dataSource
      .getRepository(User)
      .findAndCount({
        where: { companyId },
        order: { createdAt: 'DESC', id: 'ASC' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
    return paginate(users.map(view), total, query);
  }

  async findOne(companyId: string, id: string) {
    return view(await this.find(this.dataSource.manager, companyId, id));
  }

  update(
    companyId: string,
    actorId: string,
    id: string,
    { email, fullName }: UpdateUserDto,
  ) {
    return this.locked(companyId, actorId, async (manager) => {
      const user = await this.find(manager, companyId, id);
      // Adres değişirse satır başka bir kişinin hesabına bağlı kalırdı.
      if (user.accountId && email !== undefined && email !== user.email) {
        throw new ConflictException(
          'Bu üyelik bir hesaba bağlı; e-posta adresi buradan değiştirilemez.',
          { errorCode: ErrorCode.EMAIL_LINKED_TO_ACCOUNT },
        );
      }
      // Yeni adresin sahibi üyeliği baştan onaylayabilmeli.
      if (email !== undefined && email !== user.email) {
        user.claimDeclinedAt = null;
      }
      manager.merge(User, user, { email, fullName });
      return view(await manager.save(user));
    }).catch(conflictOnDuplicate(DUPLICATE));
  }

  changeRole(companyId: string, actorId: string, id: string, role: UserRole) {
    return this.locked(companyId, actorId, async (manager) => {
      const user = await this.find(manager, companyId, id);
      if (user.role === role) return view(user);
      await this.keepOneFounder(manager, user);
      user.role = role;
      await manager.save(user);
      if (role === UserRole.FOUNDER) {
        await this.assignments.reassignFrom(manager, companyId, id);
      } else if (user.isActive) {
        await this.assignments.drainUnassigned(manager, companyId);
      }
      return view(await this.find(manager, companyId, id));
    });
  }

  deactivate(companyId: string, actorId: string, id: string): Promise<void> {
    return this.locked(companyId, actorId, async (manager) => {
      const user = await this.find(manager, companyId, id);
      if (!user.isActive) return;
      await this.keepOneFounder(manager, user);
      user.isActive = false;
      await manager.save(user);
      await revokeStaffSessions(manager, companyId, id);
      await this.assignments.reassignFrom(manager, companyId, id);
    });
  }

  activate(companyId: string, actorId: string, id: string) {
    return this.locked(companyId, actorId, async (manager) => {
      const user = await this.find(manager, companyId, id);
      if (!user.isActive) {
        user.isActive = true;
        await manager.save(user);
        if (user.role === UserRole.EMPLOYEE) {
          await this.assignments.drainUnassigned(manager, companyId);
        }
      }
      return view(await this.find(manager, companyId, id));
    });
  }

  /**
   * Atama sırası ve Founder sayısı şirket satırı kilidiyle korunur; aktif
   * Founder ve aktif şirket koşulu kilit altında yeniden doğrulanır.
   */
  private locked<T>(
    companyId: string,
    actorId: string,
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return staffTransaction(
      this.dataSource,
      companyId,
      actorId,
      work,
      UserRole.FOUNDER,
    );
  }

  private async find(manager: EntityManager, companyId: string, id: string) {
    const user = await manager.findOneBy(User, { id, companyId });
    if (!user) throw new NotFoundException('Kullanıcı bulunamadı.');
    return user;
  }

  private async keepOneFounder(manager: EntityManager, user: User) {
    if (user.role !== UserRole.FOUNDER || !user.isActive) return;
    const founders = await manager.countBy(User, {
      companyId: user.companyId,
      role: UserRole.FOUNDER,
      isActive: true,
    });
    if (founders <= 1) {
      throw new ConflictException(
        'Şirketin son aktif Founder hesabı korunur.',
        {
          errorCode: ErrorCode.LAST_FOUNDER_PROTECTED,
        },
      );
    }
  }
}
