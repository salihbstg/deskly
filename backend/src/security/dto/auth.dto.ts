import { Transform } from 'class-transformer';
import { IsEmail, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { toNormalizedEmail } from '../../common/normalize-email.js';

export class LoginRequestDto {
  @IsUUID(undefined, { message: 'companyId geçerli bir UUID olmalıdır.' })
  companyId: string;

  @Transform(toNormalizedEmail)
  @IsEmail({}, { message: 'Geçerli bir e-posta adresi giriniz.' })
  @MaxLength(254)
  email: string;
}

export class CreateSessionDto {
  @IsString()
  @Length(20, 200, { message: 'Geçersiz token.' })
  token: string;
}
