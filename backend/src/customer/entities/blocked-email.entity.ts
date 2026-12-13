import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { Company } from '../../company/entities/company.entity.js';
import { User } from '../../user/entities/user.entity.js';

@Entity('blocked_emails')
@Unique('uq_blocked_emails_company_email', ['companyId', 'email'])
@ForeignKey(() => User, ['companyId', 'blockedById'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@Check('chk_blocked_emails_email', `"email" = lower(btrim("email"))`)
@Index('idx_blocked_emails_blocked_by', ['companyId', 'blockedById'])
export class BlockedEmail {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id', type: 'uuid' })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({ name: 'blocked_by_id', type: 'uuid' })
  blockedById: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
