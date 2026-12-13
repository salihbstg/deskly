import { IsEnum, IsUUID, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../common/pagination.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';

/** `assigneeId` için atanmamış ticket'ları seçen değer. */
export const UNASSIGNED = 'none';

export class ListTicketsQueryDto extends PaginationQueryDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(TicketStatus, { message: 'Geçersiz ticket durumu.' })
  status?: TicketStatus;

  @ValidateIf((_, value) => value !== undefined)
  @IsUUID(undefined, { message: 'categoryId geçerli bir UUID olmalıdır.' })
  categoryId?: string;

  @ValidateIf((_, value) => value !== undefined && value !== UNASSIGNED)
  @IsUUID(undefined, { message: 'assigneeId bir UUID veya "none" olmalıdır.' })
  assigneeId?: string;
}
