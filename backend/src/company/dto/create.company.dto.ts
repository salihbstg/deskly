import { Type } from 'class-transformer';
import {
  IsDefined,
  IsNotEmpty,
  IsObject,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

/** E-posta istekten alınmaz: kurucunun adresi oturumdaki hesabınkidir. */
export class CreateFounderDto {
  @IsString({ message: 'Kurucu adı bir metin olmalıdır.' })
  @IsNotEmpty({ message: 'Kurucu adı boş bırakılamaz.' })
  @MaxLength(150)
  fullName: string;
}

export class CreateCompanyDto {
  @IsString({ message: 'Şirket adı bir metin olmalıdır.' })
  @IsNotEmpty({ message: 'Şirket adı boş bırakılamaz.' })
  @MaxLength(100, { message: 'Şirket adı en fazla 100 karakter olabilir.' })
  name: string;

  @IsDefined({ message: 'Kurucu bilgileri zorunludur.' })
  @IsObject()
  @ValidateNested()
  @Type(() => CreateFounderDto)
  founder: CreateFounderDto;
}
