import { Transform, TransformFnParams } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Şirket ve requester kimliği gövdeden değil, oturum veya token'dan gelir. */
export class CreateTicketDto {
  @IsUUID(undefined, { message: 'categoryId geçerli bir UUID olmalıdır.' })
  categoryId: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Konu boş bırakılamaz.' })
  @MaxLength(200)
  subject: string;

  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Mesaj boş bırakılamaz.' })
  @MaxLength(10_000)
  message: string;

  /** Yalnızca misafir: e-postadaki doğrulama token'ı. */
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(20, 200, { message: 'Geçersiz token.' })
  verificationToken?: string;
}
