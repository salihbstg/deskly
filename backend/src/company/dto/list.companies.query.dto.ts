import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export class ListCompaniesQueryDto {
  @Type(() => Number)
  @IsInt({ message: 'page bir tam sayı olmalıdır.' })
  @Min(1, { message: 'page en az 1 olmalıdır.' })
  page: number = 1;

  @Type(() => Number)
  @IsInt({ message: 'limit bir tam sayı olmalıdır.' })
  @Min(1, { message: 'limit en az 1 olmalıdır.' })
  @Max(100, { message: 'limit en fazla 100 olabilir.' })
  limit: number = 10;
}
