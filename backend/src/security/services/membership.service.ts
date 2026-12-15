import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource, EntityManager, IsNull } from 'typeorm';
import { ErrorCode } from '../../common/errors/error-code.js';
import { Company } from '../../company/entities/company.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { UserRole } from '../../user/enums/user-role.enum.js';
import { AccountContext, JwtPayload } from '../auth.types.js';
import { MembershipDto } from '../dto/account.dto.js';
import { Account } from '../entities/account.entity.js';
import { AuthSession } from '../entities/auth-session.entity.js';
import { SessionSubject } from '../enums/session-subject.enum.js';
import { SESSION_LIFETIMES } from './session.service.js';

const ENTITIES = { staff: User, customer: Customer };
/** Hesap oturumunda her bağlamın süre kuralı ve son kullanım sütunu. */
const CONTEXTS = {
  staff: { subject: SessionSubject.STAFF, lastUsed: 'staffLastUsedAt' },
  customer: {
    subject: SessionSubject.CUSTOMER,
    lastUsed: 'customerLastUsedAt',
  },
} as const;

const notFound = () => new NotFoundException('Üyelik bulunamadı.');

interface Row {
  type: 'staff' | 'customer';
  company_id: string;
  company_name: string;
  account_id: string | null;
  role: UserRole | null;
}

/**
 * Hesabın şirket üyelikleri. Aynı adresli kayıtlar kişi onaylamadan bağlanmaz;
 * onay bekleyenler için yalnızca şirket adı ve üyelik türü gösterilir.
 */
@Injectable()
export class MembershipService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
  ) {}

  async list(accountId: string) {
    const { manager } = this.dataSource;
    const { email } = await manager.findOneByOrFail(Account, { id: accountId });
    const select = (table: string, type: string, role: string) =>
      `SELECT '${type}' AS type, m.company_id, c.name AS company_name,
              m.account_id, ${role} AS role
       FROM ${table} m JOIN companies c ON c.id = m.company_id AND c.is_active
       WHERE m.is_active AND (m.account_id = $1 OR
         (m.account_id IS NULL AND m.email = $2 AND m.claim_declined_at IS NULL))`;
    const rows: Row[] = await manager.query(
      `${select('users', 'staff', 'm.role::text')}
       UNION ALL ${select('customers', 'customer', 'NULL')}
       ORDER BY company_name, company_id, type DESC`,
      [accountId, email],
    );
    const view = (r: Row) => ({
      type: r.type,
      companyId: r.company_id,
      companyName: r.company_name,
    });
    return {
      memberships: rows
        .filter((r) => r.account_id)
        .map((r) => ({ ...view(r), ...(r.role && { role: r.role }) })),
      pending: rows.filter((r) => !r.account_id).map(view),
    };
  }

  /** Yinelenen onay başarılı sayılır. */
  claim(accountId: string, dto: MembershipDto): Promise<void> {
    return this.decide(accountId, dto, async (manager, id) => {
      await manager.update(ENTITIES[dto.type], id, {
        accountId,
        claimDeclinedAt: null,
      });
      if (dto.type === 'customer') {
        // Hesap adresi doğrulanmıştır; ilk doğrulama zamanı korunur.
        await manager.update(
          Customer,
          { id, emailVerifiedAt: IsNull() },
          { emailVerifiedAt: new Date() },
        );
      }
    });
  }

  /** Kayıt değişmez, yalnızca bir daha sorulmaz. */
  decline(accountId: string, dto: MembershipDto): Promise<void> {
    return this.decide(accountId, dto, async (manager, id) => {
      await manager.update(ENTITIES[dto.type], id, {
        claimDeclinedAt: new Date(),
      });
    });
  }

  /** Seçilen üyelik için, o üyeliğin süre kuralıyla access token verir. */
  async context(
    auth: AccountContext & { sessionId?: string },
    { type, companyId }: MembershipDto,
  ) {
    const { manager } = this.dataSource;
    const found = await manager.findOneBy<User | Customer>(ENTITIES[type], {
      companyId,
      accountId: auth.id,
      isActive: true,
    });
    const companyActive = await manager.existsBy(Company, {
      id: companyId,
      isActive: true,
    });
    if (!found || !companyActive) throw notFound();

    const session = await manager.findOneByOrFail(AuthSession, {
      id: auth.sessionId!,
    });
    const { subject, lastUsed } = CONTEXTS[type];
    const { idle, absolute } = SESSION_LIFETIMES[subject];
    const now = Date.now();
    // Oturumun açılışı parolanın son girildiği andır.
    const openedAt = session.createdAt.getTime();
    if (
      now - openedAt >= absolute ||
      now - (session[lastUsed]?.getTime() ?? openedAt) >= idle
    ) {
      throw new ForbiddenException(
        'Devam etmek için parolanızla giriş yapın.',
        {
          errorCode: ErrorCode.REAUTH_REQUIRED,
        },
      );
    }
    await manager.update(AuthSession, session.id, {
      [lastUsed]: new Date(now),
    });

    const payload: JwtPayload = {
      sub: found.id,
      companyId,
      type,
      ...('sessionVersion' in found && { ver: found.sessionVersion }),
      sid: session.id,
    };
    return {
      accessToken: await this.jwtService.signAsync(payload),
      tokenType: 'Bearer',
    };
  }

  /**
   * Kilit sırası şirket → hesap → üyelik. Hesap kilidi, eşzamanlı e-posta
   * değişikliğinden sonraki güncel adresin okunmasını sağlar.
   */
  private decide(
    accountId: string,
    { type, companyId }: MembershipDto,
    work: (manager: EntityManager, membershipId: string) => Promise<void>,
  ): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const company = await manager.findOne(Company, {
        where: { id: companyId },
        lock: { mode: 'for_no_key_update' },
      });
      const account = await manager.findOne(Account, {
        where: { id: accountId },
        lock: { mode: 'pessimistic_read' },
      });
      if (!company?.isActive || !account) throw notFound();
      const found = await manager.findOne<User | Customer>(ENTITIES[type], {
        where: { companyId, email: account.email, isActive: true },
        lock: { mode: 'pessimistic_write' },
      });
      if (!found || (found.accountId && found.accountId !== accountId)) {
        throw notFound();
      }
      // Zaten bağlı üyelik reddedilerek veya yeniden onaylanarak değişmez.
      if (!found.accountId) await work(manager, found.id);
    });
  }
}
