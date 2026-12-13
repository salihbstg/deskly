import { Transform, TransformFnParams } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';

const trim = ({ value }: TransformFnParams): unknown =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCategoryDto {
  @Transform(trim)
  @IsString({ message: 'Kategori adı bir metin olmalıdır.' })
  @IsNotEmpty({ message: 'Kategori adı boş bırakılamaz.' })
  @MaxLength(100, { message: 'Kategori adı en fazla 100 karakter olabilir.' })
  name: string;
}

export class UpdateCategoryDto {
  // IsOptional yerine ValidateIf: null değerler de reddedilsin.
  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString({ message: 'Kategori adı bir metin olmalıdır.' })
  @IsNotEmpty({ message: 'Kategori adı boş bırakılamaz.' })
  @MaxLength(100, { message: 'Kategori adı en fazla 100 karakter olabilir.' })
  name?: string;
}
