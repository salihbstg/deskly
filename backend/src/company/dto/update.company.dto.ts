import {
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { CustomerAccessMode } from '../enums/customer_access_mode.js';

export class UpdateCompanyDto {
  // IsOptional yerine ValidateIf: null değerler de reddedilsin.
  @ValidateIf((_, value) => value !== undefined)
  @IsString({ message: 'Şirket adı bir metin olmalıdır.' })
  @IsNotEmpty({ message: 'Şirket adı boş bırakılamaz.' })
  @MaxLength(100, { message: 'Şirket adı en fazla 100 karakter olabilir.' })
  name?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(CustomerAccessMode, { message: 'Geçersiz müşteri erişim modu.' })
  customerAccessMode?: CustomerAccessMode;
}
