import { randomUUID } from 'node:crypto';
import {
  applyDecorators,
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UseInterceptors,
} from '@nestjs/common';
import {
  FilesInterceptor,
  MulterModuleOptions,
} from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { catchError, mergeMap } from 'rxjs';
import { FileStorage } from '../../storage/file-storage.js';
import { MAX_FILE_BYTES, MAX_FILES } from './file-inspection.js';

export const multerOptions = (storage: FileStorage): MulterModuleOptions => ({
  storage: diskStorage({
    destination: (_request, _file, done) => done(null, storage.tempDir),
    filename: (_request, _file, done) => done(null, `${randomUUID()}.part`),
  }),
  limits: {
    files: MAX_FILES,
    fileSize: MAX_FILE_BYTES,
    fields: 10,
    fieldSize: 64 * 1024,
    parts: MAX_FILES + 10,
  },
  // Türkçe dosya adları latin1 olarak bozulmasın.
  defParamCharset: 'utf8',
});

/** İstek nasıl biterse bitsin geçici dosyaları siler. */
@Injectable()
class TempFileCleanup implements NestInterceptor {
  constructor(private readonly storage: FileStorage) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    const request = context
      .switchToHttp()
      .getRequest<{ files?: Express.Multer.File[] }>();
    // Taşınanlar artık yoktur; silinemeyenleri temizlik işi toplar.
    const clean = () =>
      Promise.allSettled(
        (request.files ?? []).map((f) => this.storage.removeTemp(f.path)),
      );
    // Yanıt, temizlik bittikten sonra gönderilir.
    return next.handle().pipe(
      mergeMap(async (value: unknown) => {
        await clean();
        return value;
      }),
      catchError(async (error: unknown) => {
        await clean();
        throw error;
      }),
    );
  }
}

/** `files` alanını kabul eder; JSON istekleri aynen geçer. */
export const AcceptsAttachments = () =>
  applyDecorators(
    UseInterceptors(TempFileCleanup, FilesInterceptor('files', MAX_FILES)),
  );
