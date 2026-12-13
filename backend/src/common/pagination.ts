import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class PaginationQueryDto {
  @Type(() => Number)
  @IsInt({ message: 'page bir tam sayı olmalıdır.' })
  @Min(1)
  page: number = 1;

  @Type(() => Number)
  @IsInt({ message: 'limit bir tam sayı olmalıdır.' })
  @Min(1)
  @Max(100)
  limit: number = 10;
}

export const paginate = <T>(
  data: T[],
  total: number,
  { page, limit }: PaginationQueryDto,
) => ({
  data,
  meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
});
