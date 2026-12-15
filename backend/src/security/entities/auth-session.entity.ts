import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Company } from '../../company/entities/company.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { Ticket } from '../../ticket/entities/ticket.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { SessionSubject } from '../enums/session-subject.enum.js';
import { Account } from './account.entity.js';

/**
 * Bir cihazdaki oturum. Tam olarak bir öznesi vardır; composite FK'ler özneyi
 * şirketle birlikte bağlar.
 */
@Entity('auth_sessions')
@ForeignKey(() => User, ['companyId', 'userId'], ['companyId', 'id'], {
  onDelete: 'CASCADE',
})
@ForeignKey(() => Customer, ['companyId', 'customerId'], ['companyId', 'id'], {
  onDelete: 'CASCADE',
})
@ForeignKey(() => Ticket, ['companyId', 'ticketId'], ['companyId', 'id'], {
  onDelete: 'CASCADE',
})
@Check(
  'chk_auth_sessions_subject',
  `("subject_type" = 'STAFF') = ("user_id" IS NOT NULL) AND ("subject_type" = 'CUSTOMER') = ("customer_id" IS NOT NULL) AND ("subject_type" = 'GUEST') = ("ticket_id" IS NOT NULL) AND ("subject_type" = 'ACCOUNT') = ("account_id" IS NOT NULL) AND ("subject_type" = 'ACCOUNT') = ("company_id" IS NULL)`,
)
@Index('idx_auth_sessions_user', ['companyId', 'userId'])
@Index('idx_auth_sessions_customer', ['companyId', 'customerId'])
@Index('idx_auth_sessions_ticket', ['companyId', 'ticketId'])
@Index('idx_auth_sessions_account', ['accountId'])
export class AuthSession {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Yalnızca hesap oturumunda boştur. */
  @Column({ name: 'company_id', type: 'uuid', nullable: true })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string | null;

  @Column({
    name: 'subject_type',
    type: 'enum',
    enum: SessionSubject,
    enumName: 'session_subject_enum',
  })
  subjectType: SessionSubject;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ name: 'customer_id', type: 'uuid', nullable: true })
  customerId: string | null;

  @Column({ name: 'ticket_id', type: 'uuid', nullable: true })
  ticketId: string | null;

  @Column({ name: 'account_id', type: 'uuid', nullable: true })
  @ForeignKey(() => Account, { onDelete: 'CASCADE' })
  accountId: string | null;

  /** Açılış anındaki müşteri oturum sürümü veya ticket erişim sürümü. */
  @Column({ name: 'subject_version', type: 'integer', default: 0 })
  subjectVersion: number;

  @Column({ name: 'user_agent', type: 'varchar', length: 255, nullable: true })
  userAgent: string | null;

  @Column({ name: 'last_used_at', type: 'timestamptz' })
  lastUsedAt: Date;

  /** Hesap oturumunda personel bağlamının son alınışı. */
  @Column({ name: 'staff_last_used_at', type: 'timestamptz', nullable: true })
  staffLastUsedAt: Date | null;

  @Column({
    name: 'customer_last_used_at',
    type: 'timestamptz',
    nullable: true,
  })
  customerLastUsedAt: Date | null;

  /** Yenilemeyle ileri alınır; absoluteExpiresAt'i geçemez. */
  @Column({ name: 'idle_expires_at', type: 'timestamptz' })
  idleExpiresAt: Date;

  @Column({ name: 'absolute_expires_at', type: 'timestamptz' })
  absoluteExpiresAt: Date;

  @Column({ name: 'revoked_at', type: 'timestamptz', nullable: true })
  revokedAt: Date | null;

  @Column({
    name: 'revoke_reason',
    type: 'varchar',
    length: 20,
    nullable: true,
  })
  revokeReason: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
