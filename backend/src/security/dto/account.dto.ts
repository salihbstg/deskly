import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsString,
  IsOptional,
  IsUUID,
  Length,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { toNormalizedEmail } from '../../common/normalize-email.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '../password.js';

export class AccountEmailDto {
  @Transform(toNormalizedEmail)
  @IsEmail({}, { message: 'Geçerli bir e-posta adresi giriniz.' })
  @MaxLength(254)
  email: string;
}

export class LinkTargetDto {
  @IsIn(['staff', 'customer'])
  type: 'staff' | 'customer';

  @IsUUID()
  companyId: string;

  @IsUUID()
  ticketId: string;
}

export class AccountLinkDto extends AccountEmailDto {
  /** Hesap açıldıktan veya parola yenilendikten sonra dönülecek ticket. */
  @IsOptional()
  @ValidateNested()
  @Type(() => LinkTargetDto)
  target?: LinkTargetDto;
}

export class AccountLoginDto extends AccountEmailDto {
  // Alt sınır uygulanmaz: kural değişse de eski parola girilebilmeli.
  @IsString()
  @Length(1, PASSWORD_MAX_LENGTH, { message: 'Parolanızı girin.' })
  password: string;
}

export class SetPasswordDto {
  @IsString()
  @Length(20, 200, { message: 'Geçersiz token.' })
  token: string;

  @IsString()
  @Length(PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH, {
    message: `Parola ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} karakter olmalıdır.`,
  })
  password: string;
}

export class TokenDto {
  @IsString()
  @Length(20, 200, { message: 'Geçersiz token.' })
  token: string;
}

export class MembershipDto {
  @IsIn(['staff', 'customer'])
  type: 'staff' | 'customer';

  @IsUUID()
  companyId: string;
}
