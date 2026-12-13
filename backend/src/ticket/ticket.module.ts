import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MulterModule } from '@nestjs/platform-express';
import { FileStorage } from '../storage/file-storage.js';
import { StorageModule } from '../storage/storage.module.js';
import { AttachmentCleanupService } from './attachments/attachment-cleanup.service.js';
import { AttachmentService } from './attachments/attachment.service.js';
import { GuestUploadGuard } from './attachments/guest-upload.guard.js';
import { multerOptions } from './attachments/upload.js';
import { CategoryModule } from '../category/category.module.js';
import { RateLimitModule } from '../common/rate-limit.js';
import { CustomerModule } from '../customer/customer.module.js';
import { EmailModule } from '../email/email.module.js';
import { RequesterTicketController } from './controllers/requester-ticket.controller.js';
import { StaffTicketController } from './controllers/staff-ticket.controller.js';
import { TicketController } from './controllers/ticket.controller.js';
import { TicketQueryService } from './services/ticket-query.service.js';
import { TicketMessageService } from './services/ticket-message.service.js';
import { TicketStatusService } from './services/ticket-status.service.js';
import { TicketAutoCloseService } from './services/ticket-auto-close.service.js';
import { ManualAssignmentService } from './services/manual-assignment.service.js';
import { TicketCreationService } from './services/ticket-creation.service.js';
import { TicketAssignmentModule } from './ticket-assignment.module.js';
import { TicketAssignmentHistory } from './entities/ticket-assignment-history.entity.js';
import { TicketAttachment } from './entities/ticket-attachment.entity.js';
import { TicketMessage } from './entities/ticket-message.entity.js';
import { TicketStatusHistory } from './entities/ticket-status-history.entity.js';
import { Ticket } from './entities/ticket.entity.js';
import { MessageRateLimitGuard } from './message-rate-limit.guard.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Ticket,
      TicketMessage,
      TicketAttachment,
      TicketStatusHistory,
      TicketAssignmentHistory,
    ]),
    CategoryModule,
    CustomerModule,
    EmailModule,
    RateLimitModule,
    TicketAssignmentModule,
    StorageModule,
    MulterModule.registerAsync({
      imports: [StorageModule],
      inject: [FileStorage],
      useFactory: multerOptions,
    }),
  ],
  controllers: [
    TicketController,
    StaffTicketController,
    RequesterTicketController,
  ],
  providers: [
    TicketCreationService,
    TicketQueryService,
    TicketMessageService,
    TicketStatusService,
    TicketAutoCloseService,
    ManualAssignmentService,
    AttachmentService,
    AttachmentCleanupService,
    GuestUploadGuard,
    MessageRateLimitGuard,
  ],
})
export class TicketModule {}
