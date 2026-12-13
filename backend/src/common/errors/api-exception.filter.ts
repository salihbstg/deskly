import { STATUS_CODES } from 'node:http';
import { ArgumentsHost, Catch, HttpException, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { StorageError } from '../../storage/cloudinary-storage.js';
import { currentRequest, loggablePath } from '../request-context.js';
import { defaultError, ErrorCode } from './error-code.js';
import { errorBody, ErrorDetail, ErrorInfo } from './error-response.js';

export interface DescribedError extends ErrorInfo {
  /** Yalnızca log'a yazılır; kişisel veri veya gizli değer içermemelidir. */
  log?: string;
  stack?: string;
}

/** Multer'ın İngilizce mesajları yerine; kodlar `cause` üzerinden okunur. */
const UPLOAD_MESSAGES: Record<string, string> = {
  LIMIT_FILE_SIZE: 'Dosya boyutu 10 MB aşıyor.',
  LIMIT_FILE_COUNT: 'Tek istekte en fazla 3 dosya gönderilebilir.',
  LIMIT_UNEXPECTED_FILE:
    'En fazla 3 dosya, yalnızca "files" alanıyla gönderilebilir.',
};

const NETWORK_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

/** Ağ hataları ve PostgreSQL bağlantı/kapanma kodları. */
export const isConnectionCode = (code: unknown): boolean =>
  typeof code === 'string' &&
  (NETWORK_CODES.has(code) || /^(08\w{3}|57P0[123]|53300)$/.test(code));

/** Hata mesajı değer içerebilir; yalnızca "at ..." satırları alınır. */
export const stackFrames = (error: unknown): string | undefined =>
  error instanceof Error
    ? error.stack
        ?.split('\n')
        .filter((line) => /^\s+at /.test(line))
        .join('\n')
    : undefined;

function describeHttp(exception: HttpException): DescribedError {
  const status = exception.getStatus();
  const response = exception.getResponse();
  const body = (
    typeof response === 'object' ? response : { message: response }
  ) as { message?: string | string[]; details?: ErrorDetail[] };
  const fallback = defaultError(status);
  const code = (exception.errorCode as ErrorCode | undefined) ?? fallback.code;
  const message = [body.message ?? []].flat().join(', ');
  const cause = exception.cause as { code?: string } | undefined;

  // Parse*Pipe hataları.
  if (message.startsWith('Validation failed (')) {
    return {
      status,
      code: ErrorCode.VALIDATION_ERROR,
      message: 'Gönderilen bilgiler geçersiz.',
    };
  }
  // Multer ve body-parser mesajları istek içeriğinden parça taşıyabilir.
  if (cause) {
    return {
      status,
      code,
      message: UPLOAD_MESSAGES[cause.code ?? ''] ?? fallback.message,
    };
  }
  // Nest'in İngilizce varsayılanları ve 500 ayrıntıları dışarı verilmez.
  const generic =
    !message ||
    status === 500 ||
    message === STATUS_CODES[status] ||
    message.startsWith('Cannot ');
  return {
    status,
    code,
    message: generic ? fallback.message : message,
    details: body.details,
  };
}

/**
 * Tüm hataları tek biçime çevirir ve güvenli biçimde loglar. Hata mesajları
 * (SQL, parametre, istek içeriği taşıyabilir) loglanmaz.
 */
@Catch()
export class ApiExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger('ApiError');

  override catch(exception: unknown, host: ArgumentsHost): void {
    const error = this.describe(exception);
    const context = currentRequest();
    const type =
      (exception as object | null | undefined)?.constructor?.name ??
      typeof exception;
    const line = `requestId=${context.requestId} method=${context.method} path=${loggablePath(context.path)} status=${error.status} code=${error.code} type=${type}${error.log ? ` ${error.log}` : ''}`;
    if (error.status >= 500) this.logger.error(line, error.stack);
    else this.logger.warn(line);

    super.catch(
      new HttpException(errorBody(error, context), error.status),
      host,
    );
  }

  protected describe(exception: unknown): DescribedError {
    if (exception instanceof HttpException) {
      return { ...describeHttp(exception), stack: stackFrames(exception) };
    }
    // Mesajı yalnızca işlem adı ve durum kodudur.
    if (exception instanceof StorageError) {
      return {
        status: 500,
        code: ErrorCode.STORAGE_UNAVAILABLE,
        message: 'Dosya depolama şu anda kullanılamıyor.',
        log: exception.message,
        stack: stackFrames(exception),
      };
    }
    const { code, expose, statusCode } = (exception ?? {}) as {
      code?: unknown;
      expose?: unknown;
      statusCode?: unknown;
    };
    if (isConnectionCode(code)) {
      return {
        ...defaultError(503),
        log: `code=${code as string}`,
        stack: stackFrames(exception),
      };
    }
    // "http-errors" biçimli 4xx: Nest'in varsayılan davranışındaki durum korunur.
    if (
      typeof expose === 'boolean' &&
      typeof statusCode === 'number' &&
      statusCode < 500
    ) {
      return defaultError(statusCode);
    }
    return { ...defaultError(500), stack: stackFrames(exception) };
  }
}
