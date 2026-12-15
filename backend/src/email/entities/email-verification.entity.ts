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
import type { LinkTarget } from '../link-target.js';
import { Ticket } from '../../ticket/entities/ticket.entity.js';
import { VerificationPurpose } from '../enums/verification-purpose.enum.js';

@Entity('email_verifications')
@Unique('uq_email_verifications_token_hash', ['tokenHash'])
@ForeignKey(() => Ticket, ['companyId', 'ticketId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@Check('chk_email_verifications_email', `"email" = lower(btrim("email"))`)
@Check(
  'chk_email_verifications_ticket',
  `("purpose" = 'TICKET_ACCESS') = ("ticket_id" IS NOT NULL)`,
)
@Check(
  'chk_email_verifications_account',
  `("purpose" = 'ACCOUNT_EMAIL_CHANGE') = ("account_id" IS NOT NULL)`,
)
@Check(
  'chk_email_verifications_target',
  `"target" IS NULL OR "purpose" IN ('ACCOUNT_SETUP', 'PASSWORD_RESET')`,
)
@Check(
  'chk_email_verifications_company',
  `("purpose" IN ('ACCOUNT_SETUP', 'PASSWORD_RESET', 'ACCOUNT_EMAIL_CHANGE')) = ("company_id" IS NULL)`,
)
@Check('chk_email_verifications_expiry', `"expires_at" > "created_at"`)
@Check(
  'chk_email_verifications_consumed',
  `"consumed_at" IS NULL OR "consumed_at" <= "expires_at"`,
)
@Index('idx_email_verifications_scope', ['companyId', 'email', 'purpose'])
@Index('idx_email_verifications_ticket', ['companyId', 'ticketId'])
@Index('idx_email_verifications_expires_at', ['expiresAt'])
export class EmailVerification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Yalnızca hesap e-postalarında boştur. */
  @Column({ name: 'company_id', type: 'uuid', nullable: true })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string | null;

  /** Yalnızca hesap e-postası değişikliğinde doludur. */
  @Column({ name: 'account_id', type: 'uuid', nullable: true })
  @ForeignKey(() => Account, { onDelete: 'CASCADE' })
  accountId: string | null;

  /** Yalnızca hesap kurulumu ve parola sıfırlamada: dönülecek ticket. */
  @Column({ type: 'jsonb', nullable: true })
  target: LinkTarget | null;

  @Column({ name: 'ticket_id', type: 'uuid', nullable: true })
  ticketId: string | null;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({
    type: 'enum',
    enum: VerificationPurpose,
    enumName: 'verification_purpose_enum',
  })
  purpose: VerificationPurpose;

  @Column({ name: 'token_hash', type: 'varchar', length: 128 })
  tokenHash: string;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt: Date;

  @Column({ name: 'consumed_at', type: 'timestamptz', nullable: true })
  consumedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
