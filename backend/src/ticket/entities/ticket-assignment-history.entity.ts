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
import { AssignmentMethod } from '../enums/assignment-method.enum.js';
import { AssignmentReason } from '../enums/assignment-reason.enum.js';
import { Ticket } from './ticket.entity.js';

@Entity('ticket_assignment_history')
@ForeignKey(() => Ticket, ['companyId', 'ticketId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@ForeignKey(
  () => User,
  ['companyId', 'previousAssigneeId'],
  ['companyId', 'id'],
  { onDelete: 'RESTRICT' },
)
@ForeignKey(() => User, ['companyId', 'newAssigneeId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@ForeignKey(
  () => User,
  ['companyId', 'assignedByUserId'],
  ['companyId', 'id'],
  { onDelete: 'RESTRICT' },
)
@Check(
  'chk_assignment_history_actor',
  `("method" = 'AUTO') = ("assigned_by_user_id" IS NULL)`,
)
@Check(
  'chk_assignment_history_reason',
  `("method" = 'MANUAL') = ("reason" = 'MANUAL')`,
)
@Check(
  'chk_assignment_history_change',
  `"previous_assignee_id" IS DISTINCT FROM "new_assignee_id"`,
)
@Index('idx_assignment_history_ticket', ['companyId', 'ticketId', 'createdAt'])
@Index('idx_assignment_history_previous', ['companyId', 'previousAssigneeId'])
@Index('idx_assignment_history_new', ['companyId', 'newAssigneeId'])
@Index('idx_assignment_history_actor', ['companyId', 'assignedByUserId'])
export class TicketAssignmentHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id', type: 'uuid' })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string;

  @Column({ name: 'ticket_id', type: 'uuid' })
  ticketId: string;

  @Column({ name: 'previous_assignee_id', type: 'uuid', nullable: true })
  previousAssigneeId: string | null;

  @Column({ name: 'new_assignee_id', type: 'uuid', nullable: true })
  newAssigneeId: string | null;

  @Column({
    type: 'enum',
    enum: AssignmentMethod,
    enumName: 'assignment_method_enum',
  })
  method: AssignmentMethod;

  @Column({
    type: 'enum',
    enum: AssignmentReason,
    enumName: 'assignment_reason_enum',
  })
  reason: AssignmentReason;

  @Column({ name: 'assigned_by_user_id', type: 'uuid', nullable: true })
  assignedByUserId: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'clock_timestamp()',
  })
  createdAt: Date;
}
