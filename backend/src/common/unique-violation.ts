import { ConflictException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import type { ErrorCode } from './errors/error-code.js';

/** PostgreSQL unique ihlalini 409'a çevirir; diğer hataları aynen fırlatır. */
export const conflictOnDuplicate =
  (message: string, errorCode?: ErrorCode) => (error: unknown) => {
    const code =
      error instanceof QueryFailedError
        ? (error.driverError as { code?: string }).code
        : undefined;
    if (code === '23505') {
      throw new ConflictException(message, { errorCode });
    }
    throw error;
  };
