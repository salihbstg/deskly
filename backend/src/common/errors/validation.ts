import { BadRequestException, ValidationError } from '@nestjs/common';
import { ErrorCode } from './error-code.js';
import type { ErrorDetail } from './error-response.js';

/** İç içe DTO hataları `founder.email` yoluyla; değerler hiç eklenmez. */
const toDetails = (errors: ValidationError[], parent = ''): ErrorDetail[] =>
  errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    return [
      ...Object.values(error.constraints ?? {}).map((message) => ({
        field,
        message,
      })),
      ...toDetails(error.children ?? [], field),
    ];
  });

export const validationException = (errors: ValidationError[]) =>
  new BadRequestException(
    { message: 'Gönderilen bilgiler geçersiz.', details: toDetails(errors) },
    { errorCode: ErrorCode.VALIDATION_ERROR },
  );
