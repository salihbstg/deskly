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

@Entity('customers')
@Unique('uq_customers_company_id', ['companyId', 'id'])
@Unique('uq_customers_company_email', ['companyId', 'email'])
@Unique('uq_customers_company_external_id', ['companyId', 'externalId'])
@ForeignKey(() => User, ['companyId', 'approvedById'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@Check('chk_customers_email', `"email" = lower(btrim("email"))`)
@Check(
  'chk_customers_approval',
  `("approved_at" IS NULL) = ("approved_by_id" IS NULL)`,
)
@Check(
  'chk_customers_external_id',
  `"external_id" IS NULL OR btrim("external_id") <> ''`,
)
@Index('idx_customers_approved_by', ['companyId', 'approvedById'])
export class Customer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id', type: 'uuid' })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string;

  @Column({ type: 'varchar', length: 254 })
  email: string;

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
