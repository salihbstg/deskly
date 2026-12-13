import { Transform, Type } from 'class-transformer';
import {
  IsDefined,
  IsEmail,
  IsNotEmpty,
  IsObject,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { toNormalizedEmail } from '../../common/normalize-email.js';

export class CreateFounderDto {
  @IsString({ message: 'Kurucu adı bir metin olmalıdır.' })
  @IsNotEmpty({ message: 'Kurucu adı boş bırakılamaz.' })
  @MaxLength(150)
  fullName: string;

  @Transform(toNormalizedEmail)
  @IsEmail({}, { message: 'Geçerli bir kurucu e-postası giriniz.' })
  @MaxLength(254)
  email: string;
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
