import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { toNormalizedEmail } from '../../common/normalize-email.js';
import { UserRole } from '../enums/user-role.enum.js';

const given = (_: object, value: unknown) => value !== undefined;

export class CreateUserDto {
  @Transform(toNormalizedEmail)
  @IsEmail({}, { message: 'Geçerli bir e-posta adresi giriniz.' })
  @MaxLength(254)
  email: string;

  @IsString()
  @IsNotEmpty({ message: 'Ad soyad boş bırakılamaz.' })
  @MaxLength(150)
  fullName: string;

  @ValidateIf(given)
  @IsEnum(UserRole, { message: 'Geçersiz rol.' })
  role?: UserRole;
}

export class UpdateUserDto {
  @ValidateIf(given)
  @Transform(toNormalizedEmail)
  @IsEmail({}, { message: 'Geçerli bir e-posta adresi giriniz.' })
  @MaxLength(254)
  email?: string;

  @ValidateIf(given)
  @IsString()
  @IsNotEmpty({ message: 'Ad soyad boş bırakılamaz.' })
  @MaxLength(150)
  fullName?: string;
}

export class ChangeRoleDto {
  @IsEnum(UserRole, { message: 'Geçersiz rol.' })
  role: UserRole;
}
