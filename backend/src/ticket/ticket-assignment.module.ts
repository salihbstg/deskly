import { Module } from '@nestjs/common';
import { NotificationService } from '../email/services/notification.service.js';
import { TicketAssignmentService } from './services/ticket-assignment.service.js';

// NotificationService durumsuzdur; EmailModule (worker, repository) gerekmez.
@Module({
  providers: [TicketAssignmentService, NotificationService],
  exports: [TicketAssignmentService],
})
export class TicketAssignmentModule {}
