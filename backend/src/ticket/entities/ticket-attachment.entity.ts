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
import { TicketMessage } from './ticket-message.entity.js';

// Ticket başına 3 dosya / toplam 20 MB sınırı uygulama katmanında denetlenir.
@Entity('ticket_attachments')
@ForeignKey(
  () => TicketMessage,
  ['companyId', 'messageId'],
  ['companyId', 'id'],
  { onDelete: 'RESTRICT' },
)
@Check(
  'chk_ticket_attachments_mime_type',
  `"mime_type" IN ('image/png', 'image/jpeg', 'text/plain', 'application/pdf')`,
)
@Check(
  'chk_ticket_attachments_size',
  `"size_bytes" > 0 AND "size_bytes" <= 20971520`,
)
@Unique('uq_ticket_attachments_storage_key', ['storageKey'])
@Index('idx_ticket_attachments_message', ['companyId', 'messageId'])
export class TicketAttachment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'company_id', type: 'uuid' })
  @ForeignKey(() => Company, { onDelete: 'RESTRICT' })
  companyId: string;

  @Column({ name: 'message_id', type: 'uuid' })
  messageId: string;

  @Column({ name: 'file_name', type: 'varchar', length: 255 })
  fileName: string;

  @Column({ name: 'mime_type', type: 'varchar', length: 50 })
  mimeType: string;

  @Column({ name: 'size_bytes', type: 'integer' })
  sizeBytes: number;

  @Column({ name: 'storage_key', type: 'varchar', length: 500 })
  storageKey: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
