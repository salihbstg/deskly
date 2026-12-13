import { Module } from '@nestjs/common';
import { TicketAssignmentService } from './services/ticket-assignment.service.js';

@Module({
  providers: [TicketAssignmentService],
  exports: [TicketAssignmentService],
})
export class TicketAssignmentModule {}
