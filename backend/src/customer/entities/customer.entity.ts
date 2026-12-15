import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Company } from '../../company/entities/company.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { Account } from '../../security/entities/account.entity.js';

@Entity('customers')
@Unique('uq_customers_company_id', ['companyId', 'id'])
@Unique('uq_customers_company_email', ['companyId', 'email'])
@Unique('uq_customers_company_external_id', ['companyId', 'externalId'])
@Unique('uq_customers_company_account', ['companyId', 'accountId'])
// Ertelenmiş: hesap e-postası değişirken iki taraf aynı transaction'da güncellenir.
@ForeignKey(() => Account, ['accountId', 'email'], ['id', 'email'], {
  onDelete: 'RESTRICT',
  deferrable: 'INITIALLY DEFERRED',
})
@Index('idx_customers_account', ['accountId'])
@Index('idx_customers_email', ['email'])
@ForeignKey(() => User, ['companyId', 'approvedById'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@Check('chk_customers_email', `"email" = lower(btrim("email"))`)
@Check(
  'chk_customers_pending_email',
  `"pending_email" IS NULL OR "pending_email" = lower(btrim("pending_email"))`,
)
@Check(
  'chk_customers_approval',
  `("approved_at" IS NULL) = ("approved_by_id" IS NULL)`,
)
@Check(
  'chk_customers_external_id',
  `"external_id" IS NULL OR btrim("external_id") <> ''`,
)
@Index('uq_customers_company_pending_email', ['companyId', 'pendingEmail'], {
  unique: true,
  where: `"pending_email" IS NOT NULL`,
})
@Index('idx_customers_approved_by', ['companyId', 'approvedById'])
export class Customer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id', type: 'uuid' })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  /**
   * Üyeliğin bağlı olduğu hesap; yalnızca kişinin onayıyla yazılır. Bağlıyken
   * `email` hesabın adresinden sapamaz.
   */
  @Column({ name: 'account_id', type: 'uuid', nullable: true })
  accountId: string | null;

  @Column({ name: 'claim_declined_at', type: 'timestamptz', nullable: true })
  claimDeclinedAt: Date | null;

  /** Doğrulanmayı bekleyen yeni adres; doğrulanana kadar `email` geçerlidir. */
  @Column({
    name: 'pending_email',
    type: 'varchar',
    length: 254,
    nullable: true,
  })
  pendingEmail: string | null;

  /** Artınca önceden verilmiş müşteri JWT'leri geçersiz olur. */
  @Column({ name: 'session_version', type: 'integer', default: 0 })
  sessionVersion: number;

  @Column({ name: 'full_name', type: 'varchar', length: 150 })
  fullName: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'email_verified_at', type: 'timestamptz', nullable: true })
  emailVerifiedAt: Date | null;

  @Column({ name: 'approved_at', type: 'timestamptz', nullable: true })
  approvedAt: Date | null;

  @Column({ name: 'approved_by_id', type: 'uuid', nullable: true })
  approvedById: string | null;

  @Column({ name: 'external_id', type: 'varchar', length: 255, nullable: true })
  externalId: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
