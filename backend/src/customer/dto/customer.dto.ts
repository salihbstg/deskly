import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { toNormalizedEmail } from '../../common/normalize-email.js';

const given = (_: object, value: unknown) => value !== undefined;

export class CreateCustomerDto {
  @Transform(toNormalizedEmail)
  @IsEmail({}, { message: 'Geçerli bir e-posta adresi giriniz.' })
  @MaxLength(254)
  email: string;

  @IsString()
  @IsNotEmpty({ message: 'Ad soyad boş bırakılamaz.' })
  @MaxLength(150)
  fullName: string;
}

export class UpdateCustomerDto {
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

export class BlockEmailDto {
  @Transform(toNormalizedEmail)
  @IsEmail({}, { message: 'Geçerli bir e-posta adresi giriniz.' })
  @MaxLength(254)
  email: string;
}
