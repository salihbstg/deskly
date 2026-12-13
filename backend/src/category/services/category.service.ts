import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { paginate, PaginationQueryDto } from '../../common/pagination.js';
import { conflictOnDuplicate } from '../../common/unique-violation.js';
import { Company } from '../../company/entities/company.entity.js';
import { staffTransaction } from '../../security/staff-transaction.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { CreateCategoryDto, UpdateCategoryDto } from '../dto/category.dto.js';
import { Category } from '../entities/category.entity.js';
import { ErrorCode } from '../../common/errors/error-code.js';

const DUPLICATE = 'Bu adda bir kategori zaten var.';

const view = (c: Category) => ({
  id: c.id,
  name: c.name,
  isActive: c.isActive,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

/** Her sorgu çağıranın JWT'sinden gelen companyId ile sınırlanır. */
@Injectable()
export class CategoryService {
  constructor(private readonly dataSource: DataSource) {}

  create(companyId: string, actorId: string, { name }: CreateCategoryDto) {
    return this.write(companyId, actorId, async (manager) =>
      view(
        await manager.save(
          Category,
          manager.create(Category, { companyId, name }),
        ),
      ),
    ).catch(conflictOnDuplicate(DUPLICATE));
  }

  async findAll(companyId: string, query: PaginationQueryDto) {
    const [categories, total] = await this.dataSource
      .getRepository(Category)
      .findAndCount({
        where: { companyId },
        order: { name: 'ASC', id: 'ASC' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      });
    return paginate(categories.map(view), total, query);
  }

  /** Pasif şirket, olmayan şirketten ayırt edilmez: 404. */
  async findActive(companyId: string) {
    const { manager } = this.dataSource;
    const active = await manager.existsBy(Company, {
      id: companyId,
      isActive: true,
    });
    if (!active) throw new NotFoundException('Şirket bulunamadı.');
    return manager.find(Category, {
      select: { id: true, name: true },
      where: { companyId, isActive: true },
      order: { name: 'ASC', id: 'ASC' },
    });
  }

  update(
    companyId: string,
    actorId: string,
    id: string,
    { name }: UpdateCategoryDto,
  ) {
    return this.write(companyId, actorId, async (manager) => {
      const category = await this.find(manager, companyId, id);
      manager.merge(Category, category, { name });
      return view(await manager.save(category));
    }).catch(conflictOnDuplicate(DUPLICATE));
  }

  /** Kategori silinmez; mevcut ticket'lar bağlı kalır. */
  deactivate(companyId: string, actorId: string, id: string): Promise<void> {
    return this.write(companyId, actorId, async (manager) => {
      const category = await this.find(manager, companyId, id);
      category.isActive = false;
      await manager.save(category);
    });
  }

  /**
   * Ticket oluşturma, şirket satırını kilitleyen kendi transaction'ında bunu
   * çağırmalıdır; pasifleştirme aynı kilidi aldığı için sonuç güncel kalır.
   */
  async assertUsable(
    manager: EntityManager,
    companyId: string,
    id: string,
  ): Promise<void> {
    const category = await this.find(manager, companyId, id);
    if (!category.isActive)
      throw new ConflictException('Kategori pasif.', {
        errorCode: ErrorCode.CATEGORY_INACTIVE,
      });
  }

  private write<T>(
    companyId: string,
    actorId: string,
    work: (manager: EntityManager) => Promise<T>,
  ) {
    return staffTransaction(
      this.dataSource,
      companyId,
      actorId,
      work,
      UserRole.FOUNDER,
    );
  }

  private async find(manager: EntityManager, companyId: string, id: string) {
    const category = await manager.findOneBy(Category, { id, companyId });
    if (!category) throw new NotFoundException('Kategori bulunamadı.');
    return category;
  }
}
