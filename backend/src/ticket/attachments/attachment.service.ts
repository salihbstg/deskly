import { readFile } from 'node:fs/promises';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  DataSource,
  EntityManager,
  FindOptionsWhere,
  In,
  QueryFailedError,
} from 'typeorm';
import { FileStorage } from '../../storage/file-storage.js';
import { TicketAttachment } from '../entities/ticket-attachment.entity.js';
import { TicketMessage } from '../entities/ticket-message.entity.js';
import { Ticket } from '../entities/ticket.entity.js';
import {
  inspectFile,
  MAX_FILE_BYTES,
  MAX_FILES,
  MAX_TOTAL_BYTES,
  sanitizeFileName,
} from './file-inspection.js';
import { ErrorCode } from '../../common/errors/error-code.js';
import { requestTag } from '../../common/request-context.js';

interface PreparedFile {
  path: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export const attachmentView = (a: TicketAttachment) => ({
  id: a.id,
  fileName: a.fileName,
  mimeType: a.mimeType,
  sizeBytes: a.sizeBytes,
});
export type AttachmentView = ReturnType<typeof attachmentView>;

/**
 * Sunucu hatayı bildirdiyse transaction kesin geri alınmıştır. Bağlantı
 * koparsa commit uygulanmış olabilir.
 */
const definitelyRolledBack = (error: unknown) => {
  if (!(error instanceof QueryFailedError)) return false;
  const { code } = error.driverError as { code?: string };
  return !!code && code !== '40003' && /^(22|23|40|P0)/.test(code);
};

/**
 * Bir isteğin dosyalarını, onu yazan DB transaction'ına bağlar. Dosyalar
 * transaction'dan önce yüklenir: ağ çağrısı sırasında DB kilidi veya
 * bağlantısı tutulmaz. Transaction başarısız olursa yüklenenler silinir.
 */
export class AttachmentWrite {
  /** Yüklemesi denenen anahtarlar; `files` ile aynı sıradadır. */
  private readonly keys: string[] = [];
  private companyId?: string;
  private bodyCompleted = false;

  constructor(
    private readonly files: PreparedFile[],
    private readonly storage: FileStorage,
    private readonly logger: Logger,
  ) {}

  get count(): number {
    return this.files.length;
  }

  /**
   * Dosyaları yükler, sonra `start` ile transaction'ı açar; gövde `body` ile
   * sarılmalıdır. Çağıran, reddedileceği belli istekleri bundan önce elemelidir.
   */
  async run<T>(
    companyId: string,
    start: (
      body: (
        work: (manager: EntityManager) => Promise<T>,
      ) => (manager: EntityManager) => Promise<T>,
    ) => Promise<T>,
  ): Promise<T> {
    try {
      await this.upload(companyId);
      return await start((work) => async (manager) => {
        const result = await work(manager);
        this.bodyCompleted = true;
        return result;
      });
    } catch (error) {
      await this.discard(error);
      throw error;
    }
  }

  /** Kilit altında kesin sonuç verir; kilitsiz çağrı yalnızca ön elemedir. */
  async assertWithinLimits(
    manager: EntityManager,
    { id: ticketId, companyId }: Ticket,
  ): Promise<void> {
    if (!this.files.length) return;
    const [used] = await manager.query(
      `SELECT count(*)::int AS count, coalesce(sum(a.size_bytes), 0)::bigint AS bytes
       FROM ticket_attachments a
       JOIN ticket_messages m
         ON m.company_id = a.company_id AND m.id = a.message_id
       WHERE m.company_id = $1 AND m.ticket_id = $2`,
      [companyId, ticketId],
    );
    const bytes = this.files.reduce((sum, f) => sum + f.sizeBytes, 0);
    if (
      used.count + this.files.length > MAX_FILES ||
      Number(used.bytes) + bytes > MAX_TOTAL_BYTES
    ) {
      throw new ConflictException(
        'Ticket başına en fazla 3 dosya ve toplam 20 MiB yüklenebilir.',
        { errorCode: ErrorCode.ATTACHMENT_LIMIT_EXCEEDED },
      );
    }
  }

  /** Çağıran ticket'ı kilitlemiş olmalıdır. Yalnızca DB'ye yazar. */
  async attach(
    manager: EntityManager,
    ticket: Ticket,
    messageId: string,
  ): Promise<AttachmentView[]> {
    if (!this.files.length) return [];
    const { companyId } = ticket;
    if (companyId !== this.companyId || this.keys.length !== this.count) {
      throw new Error('Dosyalar bu ticket için yüklenmedi.');
    }
    await this.assertWithinLimits(manager, ticket);

    const saved: AttachmentView[] = [];
    for (const [index, file] of this.files.entries()) {
      const record = await manager.save(TicketAttachment, {
        companyId,
        messageId,
        fileName: file.fileName,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        storageKey: this.keys[index],
      });
      saved.push(attachmentView(record));
    }
    return saved;
  }

  private async upload(companyId: string) {
    this.companyId = companyId;
    for (const file of this.files) {
      const key = this.storage.createKey(companyId, file.mimeType);
      // Yanıtı kaybolan yükleme de telafi edilsin diye önce listeye alınır.
      this.keys.push(key);
      await this.storage.commit(file.path, key);
    }
  }

  private async discard(error: unknown) {
    if (!this.keys.length) return;
    if (this.bodyCompleted && !definitelyRolledBack(error)) {
      this.logger.error(
        `Commit sonucu belirsiz; dosyalar korunuyor: ${this.keys.join(', ')}${requestTag()}`,
      );
      return;
    }
    for (const key of this.keys) {
      await this.storage.remove(key).catch((reason: Error) => {
        this.logger.error(
          `Dosya silinemedi, temizlik işine bırakıldı (${key}): ${reason.name}${requestTag()}`,
        );
      });
    }
  }
}

@Injectable()
export class AttachmentService {
  private readonly logger = new Logger(AttachmentService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: FileStorage,
  ) {}

  /** Geçici dosyaları içerikten doğrular; hiçbir şey yüklemez. */
  async prepare(uploads: Express.Multer.File[] = []): Promise<AttachmentWrite> {
    if (uploads.some((f) => f.size > MAX_FILE_BYTES)) {
      throw new PayloadTooLargeException('Dosya boyutu 10 MB aşıyor.');
    }
    if (uploads.reduce((sum, f) => sum + f.size, 0) > MAX_TOTAL_BYTES) {
      throw new PayloadTooLargeException('Toplam dosya boyutu 20 MiB aşıyor.');
    }
    const files: PreparedFile[] = [];
    for (const upload of uploads) {
      const fileName = sanitizeFileName(upload.originalname);
      const data = await readFile(upload.path);
      const mimeType = inspectFile(data, fileName, upload.mimetype);
      if (!mimeType) {
        throw new BadRequestException(
          'Desteklenmeyen dosya: PNG, JPEG, PDF veya UTF-8 TXT olmalı ve uzantısı içeriğiyle uyuşmalıdır.',
          { errorCode: ErrorCode.UNSUPPORTED_FILE_TYPE },
        );
      }
      files.push({
        path: upload.path,
        fileName,
        mimeType,
        sizeBytes: data.length,
      });
    }
    return new AttachmentWrite(files, this.storage, this.logger);
  }

  async byMessage(
    manager: EntityManager,
    companyId: string,
    messageIds: string[],
  ): Promise<Map<string, AttachmentView[]>> {
    const found = messageIds.length
      ? await manager.find(TicketAttachment, {
          where: { companyId, messageId: In(messageIds) },
          order: { createdAt: 'ASC', id: 'ASC' },
        })
      : [];
    const result = new Map<string, AttachmentView[]>();
    for (const attachment of found) {
      const list = result.get(attachment.messageId) ?? [];
      list.push(attachmentView(attachment));
      result.set(attachment.messageId, list);
    }
    return result;
  }

  /** Ek → mesaj → ticket zinciri çağıranın ticket kapsamıyla doğrulanır. */
  async open(scope: FindOptionsWhere<Ticket>, attachmentId: string) {
    const notFound = new NotFoundException('Ek bulunamadı.');
    const { manager } = this.dataSource;
    const ticket = await manager.findOneBy(Ticket, scope);
    if (!ticket) throw notFound;
    const { companyId, id: ticketId } = ticket;
    const attachment = await manager.findOneBy(TicketAttachment, {
      id: attachmentId,
      companyId,
    });
    const linked =
      attachment &&
      (await manager.existsBy(TicketMessage, {
        id: attachment.messageId,
        companyId,
        ticketId,
      }));
    if (!linked) throw notFound;
    const file = await this.storage.open(attachment.storageKey);
    if (!file) {
      this.logger.error(
        `Ek dosyası depoda yok: ${attachment.id}${requestTag()}`,
      );
      throw notFound;
    }
    return { ...file, ...attachmentView(attachment) };
  }
}
