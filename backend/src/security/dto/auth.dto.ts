import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { toNormalizedEmail } from '../../common/normalize-email.js';
import { SESSION_TYPES, type SessionType } from '../session-scope.js';

/** Şirket ve adresle istenen misafir bağlantıları. */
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

/** Hangi oturumun yenileneceği veya kapatılacağı. */
export class SessionScopeDto {
  @IsIn(SESSION_TYPES, { message: 'Geçersiz oturum türü.' })
  type: SessionType;

  @ValidateIf((dto: SessionScopeDto) => dto.type === 'guest')
  @IsUUID(undefined, { message: 'ticketId geçerli bir UUID olmalıdır.' })
  ticketId?: string;
}
