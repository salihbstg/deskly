import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Account } from '../../security/entities/account.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { Company } from '../entities/company.entity.js';
import { CreateCompanyDto } from '../dto/create.company.dto.js';
import { UpdateCompanyDto } from '../dto/update.company.dto.js';
import { ListCompaniesQueryDto } from '../dto/list.companies.query.dto.js';
import { ErrorCode } from '../../common/errors/error-code.js';

@Injectable()
export class CompanyService {
  constructor(
    @InjectRepository(Company)
    private readonly companyRepository: Repository<Company>,
    private readonly dataSource: DataSource,
  ) {}

  /**
   * Şirket ve ilk Founder tek transaction içinde oluşur. Founder satırı
   * doğrulanmış hesaba bağlıdır; adresi de oradan gelir.
   */
  async create(accountId: string, { name, founder }: CreateCompanyDto) {
    return this.dataSource.transaction(async (manager) => {
      // Kilit, eşzamanlı e-posta değişikliğiyle sıraya sokar.
      const account = await manager.findOneOrFail(Account, {
        where: { id: accountId },
        lock: { mode: 'pessimistic_read' },
      });
      const company = await manager.save(
        Company,
        manager.create(Company, { name }),
      );
      const { id, email, fullName } = await manager.save(User, {
        email: account.email,
        accountId: account.id,
        fullName: founder.fullName,
        companyId: company.id,
        role: UserRole.FOUNDER,
      });
      return Object.assign(company, { founder: { id, email, fullName } });
    });
  }

  /** Founder yalnızca kendi şirketini görür. */
  async findAll(companyId: string, { page, limit }: ListCompaniesQueryDto) {
    const [data, total] = await this.companyRepository.findAndCount({
      where: { id: companyId, isActive: true },
      skip: (page - 1) * limit,
      take: limit,
    });

    return {
      data,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async findOne(id: string): Promise<Company> {
    const company = await this.companyRepository.findOneBy({ id });
    if (!company) {
      throw new NotFoundException('Şirket bulunamadı.');
    }
    return company;
  }

  /** Kimliksiz portal görünümü; alanlar tek tek seçilir. */
  async findPublic(id: string) {
    const company = await this.companyRepository.findOne({
      select: { id: true, name: true, customerAccessMode: true },
      where: { id, isActive: true },
    });
    if (!company) {
      throw new NotFoundException('Şirket bulunamadı.');
    }
    return company;
  }

  update(
    id: string,
    actorId: string,
    updateCompanyDto: UpdateCompanyDto,
  ): Promise<Company> {
    return this.asFounder(id, actorId, (manager, company) => {
      manager.merge(Company, company, updateCompanyDto);
      return manager.save(company);
    });
  }

  deactivate(id: string, actorId: string): Promise<void> {
    return this.asFounder(id, actorId, async (manager, company) => {
      company.isActive = false;
      await manager.save(company);
    });
  }

  /**
   * Guard yetkiyi transaction dışında okur. Kullanıcı işlemleri de önce şirket
   * satırını kilitlediği için (aynı kilit sırası) yetki burada yeniden doğrulanır.
   */
  private asFounder<T>(
    companyId: string,
    actorId: string,
    work: (manager: EntityManager, company: Company) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      const company = await manager.findOne(Company, {
        where: { id: companyId },
        lock: { mode: 'for_no_key_update' },
      });
      if (!company) {
        throw new NotFoundException('Şirket bulunamadı.');
      }
      const stillFounder = await manager.existsBy(User, {
        id: actorId,
        companyId,
        role: UserRole.FOUNDER,
        isActive: true,
      });
      if (!stillFounder) throw new ForbiddenException();
      if (!company.isActive)
        throw new ConflictException('Şirket pasif.', {
          errorCode: ErrorCode.COMPANY_INACTIVE,
        });
      return work(manager, company);
    });
  }
}
