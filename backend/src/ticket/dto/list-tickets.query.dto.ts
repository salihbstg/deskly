import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsISO8601,
  IsNotEmpty,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  NotContains,
  ValidateBy,
  ValidateIf,
  ValidationArguments,
} from 'class-validator';
import { toNormalizedEmail } from '../../common/normalize-email.js';
import { PaginationQueryDto } from '../../common/pagination.js';
import { TicketStatus } from '../enums/ticket-status.enum.js';

/** `assigneeId` için atanmamış ticket'ları seçen değer. */
export const UNASSIGNED = 'none';

/**
 * Saat dilimi zorunlu. Fark ±14 saatle, yıl 0000 dışıyla sınırlıdır; aksi
 * değerleri veritabanı reddeder.
 */
const ZONED_DATE_TIME =
  /^(?!0000)\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?(Z|[+-](0\d|1[0-4]):[0-5]\d)$/;
const DATE_MESSAGE = (field: string) =>
  `${field} saat dilimi içeren geçerli bir ISO-8601 değeri olmalıdır.`;

/** Mikrosaniye; Date.parse milisaniyeden sonrasını atar. */
const micros = (value: string) =>
  Date.parse(value) * 1000 +
  Number(`${/\.(\d+)/.exec(value)?.[1] ?? ''}000000`.slice(3, 6));

const optional = (_: unknown, value: unknown) => value !== undefined;

export class ListTicketsQueryDto extends PaginationQueryDto {
  @ValidateIf(optional)
  @IsEnum(TicketStatus, { message: 'Geçersiz ticket durumu.' })
  status?: TicketStatus;

  @ValidateIf(optional)
  @IsUUID(undefined, { message: 'categoryId geçerli bir UUID olmalıdır.' })
  categoryId?: string;

  @ValidateIf((_, value) => value !== undefined && value !== UNASSIGNED)
  @IsUUID(undefined, { message: 'assigneeId bir UUID veya "none" olmalıdır.' })
  assigneeId?: string;

  @ValidateIf(optional)
  @IsUUID(undefined, { message: 'ticketId geçerli bir UUID olmalıdır.' })
  ticketId?: string;

  /** Yalnızca bu müşteri hesabına bağlı ticket'lar; tam eşleşme. */
  @ValidateIf(optional)
  @IsUUID(undefined, { message: 'customerId geçerli bir UUID olmalıdır.' })
  customerId?: string;

  /** Kısmi arama; bu yüzden e-posta biçimi aranmaz. */
  @Transform(toNormalizedEmail)
  @ValidateIf(optional)
  @IsString({ message: 'email bir metin olmalıdır.' })
  @IsNotEmpty({ message: 'email boş olamaz.' })
  @MaxLength(254, { message: 'email en fazla 254 karakter olabilir.' })
  @NotContains('\u0000', { message: 'email geçersiz karakter içeriyor.' })
  email?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf(optional)
  @IsString({ message: 'subject bir metin olmalıdır.' })
  @IsNotEmpty({ message: 'subject boş olamaz.' })
  @MaxLength(200, { message: 'subject en fazla 200 karakter olabilir.' })
  @NotContains('\u0000', { message: 'subject geçersiz karakter içeriyor.' })
  subject?: string;

  /** Dahil. */
  @ValidateIf(optional)
  @Matches(ZONED_DATE_TIME, { message: DATE_MESSAGE('createdFrom') })
  @IsISO8601({ strict: true }, { message: DATE_MESSAGE('createdFrom') })
  createdFrom?: string;

  /** Hariç. */
  @ValidateIf(optional)
  @Matches(ZONED_DATE_TIME, { message: DATE_MESSAGE('createdTo') })
  @IsISO8601({ strict: true }, { message: DATE_MESSAGE('createdTo') })
  @ValidateBy(
    {
      name: 'afterCreatedFrom',
      validator: {
        validate: (value: unknown, args?: ValidationArguments) => {
          const { createdFrom } = args!.object as ListTicketsQueryDto;
          if (typeof value !== 'string' || typeof createdFrom !== 'string') {
            return true;
          }
          // Biçimi bozuk değerler kendi hatasını verir (NaN >= NaN false).
          return !(micros(createdFrom) >= micros(value));
        },
      },
    },
    { message: 'createdTo, createdFrom değerinden sonra olmalıdır.' },
  )
  createdTo?: string;
}
