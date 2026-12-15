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
import { Account } from '../../security/entities/account.entity.js';
import type { LinkTarget } from '../link-target.js';
import { Ticket } from '../../ticket/entities/ticket.entity.js';
import { NotificationStatus } from '../enums/notification-status.enum.js';
import { NotificationType } from '../enums/notification-type.enum.js';

@Entity('email_notifications')
@ForeignKey(() => Ticket, ['companyId', 'ticketId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@Check(
  'chk_email_notifications_ticket',
  `("type" IN ('TICKET_VERIFICATION', 'REGISTRATION_VERIFICATION', 'STAFF_LOGIN', 'CUSTOMER_LOGIN', 'EMAIL_CHANGE', 'ACCOUNT_SETUP', 'PASSWORD_RESET', 'ACCOUNT_EMAIL_CHANGE') AND "ticket_id" IS NULL) OR ("type" IN ('TICKET_ACCESS_LINK', 'TICKET_CREATED', 'TICKET_ASSIGNED', 'NEW_MESSAGE', 'STATUS_CHANGED', 'TICKET_UNASSIGNED') AND "ticket_id" IS NOT NULL)`,
)
@Check(
  'chk_email_notifications_account',
  `("type" = 'ACCOUNT_EMAIL_CHANGE') = ("account_id" IS NOT NULL)`,
)
@Check(
  'chk_email_notifications_target',
  `"target" IS NULL OR "type" IN ('ACCOUNT_SETUP', 'PASSWORD_RESET')`,
)
@Check(
  'chk_email_notifications_company',
  `("type" IN ('ACCOUNT_SETUP', 'PASSWORD_RESET', 'ACCOUNT_EMAIL_CHANGE')) = ("company_id" IS NULL)`,
)
@Check(
  'chk_email_notifications_sent_at',
  `("status" = 'SENT') = ("sent_at" IS NOT NULL)`,
)
@Check('chk_email_notifications_attempts', `"attempts" >= 0`)
@Check(
  'chk_email_notifications_recipient',
  `"recipient_email" = lower(btrim("recipient_email"))`,
)
@Index('idx_email_notifications_outbox', ['nextAttemptAt'], {
  where: `"status" = 'PENDING'`,
})
@Index('idx_email_notifications_ticket', ['companyId', 'ticketId'])
export class EmailNotification {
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

  @Column({ name: 'recipient_email', type: 'varchar', length: 254 })
  recipientEmail: string;

  @Column({
    type: 'enum',
    enum: NotificationType,
    enumName: 'notification_type_enum',
  })
  type: NotificationType;

  @Column({
    type: 'enum',
    enum: NotificationStatus,
    enumName: 'notification_status_enum',
    default: NotificationStatus.PENDING,
  })
  status: NotificationStatus;

  @Column({ type: 'integer', default: 0 })
  attempts: number;

  @Column({ name: 'next_attempt_at', type: 'timestamptz', nullable: true })
  nextAttemptAt: Date | null;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError: string | null;

  @Column({ name: 'sent_at', type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
