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
import { Account } from '../../security/entities/account.entity.js';
import { UserRole } from '../enums/user-role.enum.js';

@Entity('users')
@Unique('uq_users_company_id', ['companyId', 'id'])
@Unique('uq_users_company_email', ['companyId', 'email'])
@Unique('uq_users_company_account', ['companyId', 'accountId'])
// Ertelenmiş: hesap e-postası değişirken iki taraf aynı transaction'da güncellenir.
@ForeignKey(() => Account, ['accountId', 'email'], ['id', 'email'], {
  onDelete: 'RESTRICT',
  deferrable: 'INITIALLY DEFERRED',
})
@Index('idx_users_account', ['accountId'])
@Index('idx_users_email', ['email'])
@Check('chk_users_email', `"email" = lower(btrim("email"))`)
@Index('idx_users_assignment_queue', ['companyId', 'lastAssignedAt'], {
  where: `"role" = 'EMPLOYEE' AND "is_active" = true`,
})
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id', type: 'uuid' })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  /**
   * Üyeliğin bağlı olduğu doğrulanmış hesap; yalnızca kişinin kendi hesap
   * oturumuyla yazılır. Bağlıyken `email` hesabın adresinden sapamaz.
   */
  @Column({ name: 'account_id', type: 'uuid', nullable: true })
  @ForeignKey(() => Account, { onDelete: 'RESTRICT' })
  accountId: string | null;

  /** Kişi "bu üyelik benim değil" dediyse onay listesinde gösterilmez. */
  @Column({ name: 'claim_declined_at', type: 'timestamptz', nullable: true })
  claimDeclinedAt: Date | null;

  @Column({ name: 'full_name', type: 'varchar', length: 150 })
  fullName: string;

  @Column({ type: 'enum', enum: UserRole, enumName: 'user_role_enum' })
  role: UserRole;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'last_assigned_at', type: 'timestamptz', nullable: true })
  lastAssignedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
