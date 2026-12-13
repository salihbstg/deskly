import { Logger, StreamableFile } from '@nestjs/common';
import type { Response } from 'express';
import { ErrorCode } from '../../common/errors/error-code.js';
import { errorBody } from '../../common/errors/error-response.js';
import { currentRequest, requestTag } from '../../common/request-context.js';
import type { AttachmentService } from './attachment.service.js';

const rfc5987 = (value: string) =>
  encodeURIComponent(value).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export function contentDisposition(fileName: string): string {
  const fallback = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${rfc5987(fileName)}`;
}

export function download(
  response: { set(headers: Record<string, string>): unknown },
  file: Awaited<ReturnType<AttachmentService['open']>>,
): StreamableFile {
  response.set({
    'Content-Type':
      file.mimeType === 'text/plain'
        ? 'text/plain; charset=utf-8'
        : file.mimeType,
    'Content-Disposition': contentDisposition(file.fileName),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  });
  if (file.size !== undefined) {
    response.set({ 'Content-Length': String(file.size) });
  }
  // Akış hata verince varsayılan işleyici ham hata mesajını döner ve loglar.
  const context = currentRequest();
  const tag = requestTag();
  return new StreamableFile(file.stream)
    .setErrorLogger((error) =>
      logger.error(`Dosya akışı kesildi: ${error.name}${tag}`),
    )
    .setErrorHandler((error, reply) => streamError(error, reply, context, tag));
}

const logger = new Logger('AttachmentDownload');

type StreamableHandlerResponse = Parameters<
  Parameters<StreamableFile['setErrorHandler']>[0]
>[1];

export function streamError(
  error: Error,
  reply: StreamableHandlerResponse,
  context = currentRequest(),
  tag = requestTag(),
): void {
  if (reply.destroyed) return;
  logger.error(`Dosya akışı hatası: ${error.name}${tag}`);
  if (reply.headersSent) {
    // Yarım dosya tamamlanmış görünmesin.
    reply.destroy?.();
    return;
  }
  const response = reply as unknown as Response;
  response.removeHeader('Content-Disposition');
  response.removeHeader('Content-Length');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  reply.statusCode = 503;
  reply.send(
    JSON.stringify(
      errorBody(
        {
          status: 503,
          code: ErrorCode.STORAGE_UNAVAILABLE,
          message: 'Dosya şu anda alınamıyor.',
        },
        context,
      ),
    ),
  );
}
