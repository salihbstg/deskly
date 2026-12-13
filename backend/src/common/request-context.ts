import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';

export interface RequestContext {
  requestId: string;
  method: string;
  /** Sorgu dizesi olmadan. */
  path: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** İstek dışında çağrılırsa tek seferlik bir kimlik üretir. */
export const currentRequest = (): RequestContext =>
  storage.getStore() ?? { requestId: randomUUID(), method: '-', path: '' };

/** İstek içindeki log satırlarına eklenir; istek dışında boştur. */
export const requestTag = (): string => {
  const id = storage.getStore()?.requestId;
  return id ? ` requestId=${id}` : '';
};

/**
 * İlk middleware olmalıdır. İstemcinin kimliği yalnızca UUID ise kabul edilir
 * (log enjeksiyonu olmasın); aksi halde sunucu üretir.
 */
export function requestContext(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const incoming = request.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && isUUID(incoming)
      ? incoming.toLowerCase()
      : randomUUID();
  response.setHeader(REQUEST_ID_HEADER, requestId);
  const path = request.originalUrl.split('?')[0];
  storage.run({ requestId, method: request.method, path }, next);
}

/**
 * Log'a yazılacak yol: route sözcükleri ve UUID'ler kalır, diğer her parça
 * (e-posta, token vb. olabilir) gizlenir.
 */
export const loggablePath = (path: string): string =>
  path
    .split('/')
    .map((part) => (/^[a-z-]{0,40}$/i.test(part) || isUUID(part) ? part : ':x'))
    .join('/');
