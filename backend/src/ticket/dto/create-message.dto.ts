import { Transform, TransformFnParams } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

/** Gönderen ve ticket gövdeden değil, oturum ve route'tan gelir. */
export class CreateMessageDto {
  @Transform(trim)
  @IsString({ message: 'Mesaj bir metin olmalıdır.' })
  @IsNotEmpty({ message: 'Mesaj boş bırakılamaz.' })
  @MaxLength(10_000, { message: 'Mesaj en fazla 10.000 karakter olabilir.' })
  content: string;
}
