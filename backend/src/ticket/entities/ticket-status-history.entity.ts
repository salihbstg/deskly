import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  ForeignKey,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Company } from '../../company/entities/company.entity.js';
import { User } from '../../user/entities/user.entity.js';
import { StatusChangeActorType } from '../enums/status-change-actor-type.enum.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';
import { Ticket } from './ticket.entity.js';

// Yalnızca ekleme yapılır; createdAt veritabanı trigger'ı tarafından atanır.
@Entity('ticket_status_history')
@ForeignKey(() => Ticket, ['companyId', 'ticketId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@ForeignKey(() => User, ['companyId', 'changedByUserId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@Check(
  'chk_status_history_actor',
  `("actor_type" = 'USER' AND "changed_by_user_id" IS NOT NULL AND "changed_by_email" IS NULL) OR ("actor_type" = 'CUSTOMER' AND "changed_by_user_id" IS NULL AND "changed_by_email" IS NOT NULL) OR ("actor_type" = 'SYSTEM' AND "changed_by_user_id" IS NULL AND "changed_by_email" IS NULL)`,
)
@Check(
  'chk_status_history_transition',
  `"previous_status" IS DISTINCT FROM "new_status" AND "previous_status" IS DISTINCT FROM 'CLOSED'`,
)
// İzinli geçişler ve her geçişi yapabilecek aktör türü.
@Check(
  'chk_status_history_allowed_transition',
  `("previous_status" IS NULL AND "new_status" = 'OPEN' AND "actor_type" = 'CUSTOMER') OR ("previous_status" IS NOT NULL AND (("previous_status" = 'OPEN' AND "new_status" IN ('IN_PROGRESS', 'RESOLVED', 'CLOSED') AND "actor_type" = 'USER') OR ("previous_status" = 'IN_PROGRESS' AND "new_status" IN ('RESOLVED', 'CLOSED') AND "actor_type" = 'USER') OR ("previous_status" = 'RESOLVED' AND "new_status" = 'OPEN' AND "actor_type" = 'CUSTOMER') OR ("previous_status" = 'RESOLVED' AND "new_status" = 'CLOSED' AND "actor_type" = 'SYSTEM')))`,
)
@Check(
  'chk_status_history_email',
  `"changed_by_email" = lower(btrim("changed_by_email"))`,
)
@Index('idx_status_history_ticket', ['companyId', 'ticketId', 'createdAt'])
@Index('idx_status_history_user', ['companyId', 'changedByUserId'])
@Index('uq_status_history_opening', ['companyId', 'ticketId'], {
  unique: true,
  where: `"previous_status" IS NULL`,
})
export class TicketStatusHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id', type: 'uuid' })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string;

  @Column({ name: 'ticket_id', type: 'uuid' })
  ticketId: string;

  @Column({
    name: 'previous_status',
    type: 'enum',
    enum: TicketStatus,
    enumName: 'ticket_status_enum',
    nullable: true,
  })
  previousStatus: TicketStatus | null;

  @Column({
    name: 'new_status',
    type: 'enum',
    enum: TicketStatus,
    enumName: 'ticket_status_enum',
  })
  newStatus: TicketStatus;

  @Column({
    name: 'actor_type',
    type: 'enum',
    enum: StatusChangeActorType,
    enumName: 'status_change_actor_type_enum',
  })
  actorType: StatusChangeActorType;

  @Column({ name: 'changed_by_user_id', type: 'uuid', nullable: true })
  changedByUserId: string | null;

  @Column({
    name: 'changed_by_email',
    type: 'varchar',
    length: 254,
    nullable: true,
  })
  changedByEmail: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'clock_timestamp()',
  })
  createdAt: Date;
}
