import { IsEnum } from 'class-validator';
import { TicketStatus } from '../enums/ticket-status.enum.js';

export class UpdateTicketStatusDto {
  @IsEnum(TicketStatus, {
    message: `Durum şunlardan biri olmalıdır: ${Object.values(TicketStatus).join(', ')}.`,
  })
  status: TicketStatus;
}
