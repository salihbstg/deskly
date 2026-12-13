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
import { Category } from '../../category/entities/category.entity.js';
import { Company } from '../../company/entities/company.entity.js';
import { Customer } from '../../customer/entities/customer.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';

// Durum geçmişi tutarlılığı migration'daki trigger'larla korunur.
@Entity('tickets')
@Unique('uq_tickets_company_id', ['companyId', 'id'])
@ForeignKey(() => Category, ['companyId', 'categoryId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@ForeignKey(() => Customer, ['companyId', 'customerId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@ForeignKey(() => User, ['companyId', 'assigneeId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@Check(
  'chk_tickets_requester_email',
  `"requester_email" = lower(btrim("requester_email"))`,
)
@Check(
  'chk_tickets_auto_close_at',
  `("status" = 'RESOLVED') = ("auto_close_at" IS NOT NULL)`,
)
@Check(
  'chk_tickets_resolved_at',
  `("status" <> 'RESOLVED' OR "resolved_at" IS NOT NULL) AND ("status" NOT IN ('OPEN', 'IN_PROGRESS') OR "resolved_at" IS NULL)`,
)
@Check(
  'chk_tickets_closed_at',
  `("status" = 'CLOSED') = ("closed_at" IS NOT NULL)`,
)
@Index('uq_tickets_active_requester', ['companyId', 'requesterEmail'], {
  unique: true,
  where: `"status" <> 'CLOSED'`,
})
@Index('uq_tickets_active_customer', ['companyId', 'customerId'], {
  unique: true,
  where: `"status" <> 'CLOSED' AND "customer_id" IS NOT NULL`,
})
@Index('idx_tickets_company_created', ['companyId', 'createdAt'])
@Index('idx_tickets_list', ['companyId', 'status', 'createdAt'])
@Index('idx_tickets_assignee', ['companyId', 'assigneeId', 'status'])
@Index('idx_tickets_category', ['companyId', 'categoryId'])
@Index('idx_tickets_customer', ['companyId', 'customerId'])
@Index('idx_tickets_unassigned', ['companyId', 'createdAt'], {
  where: `"assignee_id" IS NULL AND "status" <> 'CLOSED'`,
})
@Index('idx_tickets_auto_close', ['autoCloseAt'], {
  where: `"status" = 'RESOLVED'`,
})
export class Ticket {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id', type: 'uuid' })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string;

  @Column({ name: 'category_id', type: 'uuid' })
  categoryId: string;

  @Column({ name: 'customer_id', type: 'uuid', nullable: true })
  customerId: string | null;

  @Column({ name: 'assignee_id', type: 'uuid', nullable: true })
  assigneeId: string | null;

  @Column({ name: 'requester_email', type: 'varchar', length: 254 })
  requesterEmail: string;

  /** Artınca önceden verilmiş misafir JWT'leri geçersiz olur. */
  @Column({ name: 'access_version', type: 'integer', default: 0 })
  accessVersion: number;

  @Column({ type: 'varchar', length: 200 })
  subject: string;

  @Column({
    type: 'enum',
    enum: TicketStatus,
    enumName: 'ticket_status_enum',
    default: TicketStatus.OPEN,
  })
  status: TicketStatus;

  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ name: 'auto_close_at', type: 'timestamptz', nullable: true })
  autoCloseAt: Date | null;

  @Column({ name: 'closed_at', type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
