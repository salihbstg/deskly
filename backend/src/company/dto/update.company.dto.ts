import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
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
  // SITE_ACCOUNT MVP dışıdır; enum ve veritabanı tipi korunur.
  @IsIn([CustomerAccessMode.RESTRICTED, CustomerAccessMode.OPEN], {
    message: 'Geçersiz müşteri erişim modu.',
  })
  customerAccessMode?: CustomerAccessMode;

  /** Yalnızca bundan sonra RESOLVED olacak ticket'lara uygulanır. */
  @ValidateIf((_, value) => value !== undefined)
  @IsInt({ message: 'Otomatik kapanma süresi tam sayı (saat) olmalıdır.' })
  @Min(1, { message: 'Otomatik kapanma süresi en az 1 saat olmalıdır.' })
  @Max(168, { message: 'Otomatik kapanma süresi en fazla 168 saat olabilir.' })
  autoCloseHours?: number;
}
