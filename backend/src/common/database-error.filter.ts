import { Catch } from '@nestjs/common';
import { TypeORMError } from 'typeorm';
import {
  ApiExceptionFilter,
  DescribedError,
  isConnectionCode,
  stackFrames,
} from './errors/api-exception.filter.js';
import { defaultError } from './errors/error-code.js';

/**
 * İstemcinin anlayabileceği PostgreSQL hataları. Listede olmayanlar (not-null,
 * check, tetikleyiciler, sözdizimi...) değişmez ihlali veya kod hatasıdır: 500.
 */
const CONFLICTS: Record<string, string> = {
  '23505': 'Bu kayıt zaten var.',
  '23503': 'İlişkili kayıtlar nedeniyle işlem tamamlanamadı.',
  '40001': 'Eşzamanlı bir işlemle çakıştı. Lütfen tekrar deneyin.',
  '40P01': 'Eşzamanlı bir işlemle çakıştı. Lütfen tekrar deneyin.',
};

/**
 * TypeORM hataları sorgu parametrelerini (e-posta, ad, mesaj gövdesi) taşır;
 * yalnızca kod, tablo, kısıt ve çağrı yığını loglanır.
 */
@Catch(TypeORMError)
export class DatabaseErrorFilter extends ApiExceptionFilter {
  protected override describe(error: TypeORMError): DescribedError {
    const { code, table, constraint } =
      (error as { driverError?: Record<string, string | undefined> })
        .driverError ?? {};
    const conflict = CONFLICTS[code ?? ''];
    const described = conflict
      ? { ...defaultError(409), message: conflict }
      : defaultError(isConnectionCode(code) ? 503 : 500);
    return {
      ...described,
      log: `code=${code ?? '-'} table=${table ?? '-'} constraint=${constraint ?? '-'}`,
      stack: stackFrames(error),
    };
  }
}
