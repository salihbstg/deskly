import { currentRequest } from '../request-context.js';
import type { ErrorCode } from './error-code.js';

export interface ErrorDetail {
  field: string;
  message: string;
}

/** API'nin döndürdüğü tek hata biçimi (frontend sözleşmesi). */
export interface ErrorResponse {
  success: false;
  statusCode: number;
  code: ErrorCode;
  message: string;
  details?: ErrorDetail[];
  timestamp: string;
  path: string;
  requestId: string;
}

export interface ErrorInfo {
  status: number;
  code: ErrorCode;
  message: string;
  details?: ErrorDetail[];
}

export function errorBody(
  { status, code, message, details }: ErrorInfo,
  { requestId, path } = currentRequest(),
): ErrorResponse {
  return {
    success: false,
    statusCode: status,
    code,
    message,
    ...(details?.length ? { details } : {}),
    timestamp: new Date().toISOString(),
    path,
    requestId,
  };
}
