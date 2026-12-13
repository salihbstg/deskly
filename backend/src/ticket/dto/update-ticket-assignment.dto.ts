import { IsUUID } from 'class-validator';

/** Boş değer kabul edilmez: atama kaldırılamaz. */
export class UpdateTicketAssignmentDto {
  @IsUUID(undefined, { message: 'employeeId geçerli bir UUID olmalıdır.' })
  employeeId: string;
}
