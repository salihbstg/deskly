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
import { MessageSenderType } from '../enums/message-sender-type.enum.js';
import { Ticket } from './ticket.entity.js';

@Entity('ticket_messages')
@Unique('uq_ticket_messages_company_id', ['companyId', 'id'])
@ForeignKey(() => Ticket, ['companyId', 'ticketId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@ForeignKey(() => User, ['companyId', 'senderUserId'], ['companyId', 'id'], {
  onDelete: 'RESTRICT',
})
@Check(
  'chk_ticket_messages_sender',
  `("sender_type" = 'EMPLOYEE' AND "sender_user_id" IS NOT NULL AND "sender_email" IS NULL) OR ("sender_type" = 'CUSTOMER' AND "sender_user_id" IS NULL AND "sender_email" IS NOT NULL)`,
)
@Check(
  'chk_ticket_messages_sender_email',
  `"sender_email" = lower(btrim("sender_email"))`,
)
@Index('idx_ticket_messages_ticket', ['companyId', 'ticketId', 'createdAt'])
@Index('idx_ticket_messages_sender', ['companyId', 'senderUserId'])
export class TicketMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id', type: 'uuid' })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string;

  @Column({ name: 'ticket_id', type: 'uuid' })
  ticketId: string;

  @Column({
    name: 'sender_type',
    type: 'enum',
    enum: MessageSenderType,
    enumName: 'message_sender_type_enum',
  })
  senderType: MessageSenderType;

  @Column({ name: 'sender_user_id', type: 'uuid', nullable: true })
  senderUserId: string | null;

  @Column({ name: 'sender_email', type: 'varchar', length: 254, nullable: true })
  senderEmail: string | null;

  @Column({ type: 'text' })
  body: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
