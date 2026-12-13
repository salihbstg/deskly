import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Interval } from '@nestjs/schedule';
import {
  DataSource,
  FindOptionsWhere,
  Like,
  MoreThan,
  Repository,
} from 'typeorm';
import { FileStorage } from '../../storage/file-storage.js';
import { TicketAttachment } from '../entities/ticket-attachment.entity.js';

const HOUR = 60 * 60 * 1000;
export const TEMP_MAX_AGE = HOUR;
export const ORPHAN_MAX_AGE = 24 * HOUR;
export const CLEANUP_LOCK = 'deskly:attachment-cleanup';
const DEFAULT_MAX_DELETES = 100;
const DEFAULT_MAX_DELETE_RATIO = 0.2;
/** Bu sayıya kadar oran eşiği uygulanmaz (küçük depolarda takılmasın). */
const RATIO_FLOOR = 10;
/** Bir turda "dosya eksik mi" diye tek tek sorulacak en fazla kayıt. */
const MAX_CONFIRMATIONS = 50;
/** Doğru hesaba bağlı olduğumuzu doğrulamak için bakılan kayıt sayısı. */
const SAMPLE_SIZE = 5;

export type AbortReason =
  | 'installation-id'
  | 'foreign-records'
  | 'storage-mismatch'
  | 'marker'
  | 'threshold';

export interface CleanupReport {
  aborted: boolean;
  reason?: AbortReason;
  /** Temizliği başka bir uygulama örneği yürütüyor. */
  skipped: boolean;
  dryRun: boolean;
  temp: string[];
  orphans: string[];
  missing: string[];
}

/**
 * STORAGE_CLEANUP_MODE=delete verilmedikçe hiçbir şey silinmez. Depo temizliği
 * PostgreSQL advisory lock ile tek örnekte çalışır; uygulama açılışı ve istek
 * akışları buna bağlı değildir.
 */
@Injectable()
export class AttachmentCleanupService {
  private readonly logger = new Logger(AttachmentCleanupService.name);
  private running = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: FileStorage,
    private readonly config: ConfigService,
  ) {}

  @Interval(HOUR)
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.run();
    } catch (error) {
      this.logger.error(`Dosya temizliği başarısız: ${(error as Error).name}`);
    } finally {
      this.running = false;
    }
  }

  async run(now = Date.now()): Promise<CleanupReport> {
    const report: CleanupReport = {
      aborted: false,
      skipped: false,
      dryRun: this.config.get('STORAGE_CLEANUP_MODE') !== 'delete',
      temp: [],
      orphans: [],
      missing: [],
    };
    // Geçici dosyalar bu örneğin diskindedir; kilit gerektirmez.
    await this.sweepTemp(now, report);
    report.skipped = !(await this.exclusively(() =>
      this.sweepStorage(now, report),
    ));
    this.summarize(report);
    return report;
  }

  private async sweepTemp(now: number, report: CleanupReport) {
    for (const file of await this.storage.listTemp()) {
      if (now - file.modifiedAt.getTime() <= TEMP_MAX_AGE) continue;
      report.temp.push(file.path);
      if (!report.dryRun) {
        await this.safely(file.path, () => this.storage.removeTemp(file.path));
      }
    }
  }

  /** Session kilidi aynı bağlantıda alınıp bırakılmalıdır. */
  private async exclusively(work: () => Promise<void>): Promise<boolean> {
    const runner = this.dataSource.createQueryRunner();
    try {
      await runner.connect();
      const [{ locked }] = await runner.query(
        'SELECT pg_try_advisory_lock(hashtext($1)) AS locked',
        [CLEANUP_LOCK],
      );
      if (!locked) return false;
      try {
        await work();
      } finally {
        await runner.query('SELECT pg_advisory_unlock(hashtext($1))', [
          CLEANUP_LOCK,
        ]);
      }
      return true;
    } finally {
      await runner.release();
    }
  }

  private async sweepStorage(now: number, report: CleanupReport) {
    const abort = (reason: AbortReason, message: string) => {
      report.aborted = true;
      report.reason = reason;
      this.logger.error(`Depo temizliği durduruldu: ${message}`);
    };
    const { installationId, namespace } = this.storage;
    if (!installationId) {
      return abort('installation-id', 'STORAGE_INSTALLATION_ID geçersiz.');
    }
    const repository = this.dataSource.getRepository(TicketAttachment);
    const own: FindOptionsWhere<TicketAttachment> = {
      storageKey: Like(`%/${namespace}%`),
    };
    if ((await repository.count()) > 0 && !(await repository.existsBy(own))) {
      return abort(
        'foreign-records',
        'veritabanındaki ekler başka bir kurulum kimliğine ait.',
      );
    }
    // Sahiplik kaydı yazılmadan önce: yanlış cloud hesabında kayıtlar bulunmaz.
    if (!(await this.recordsPresent(repository, own))) {
      return abort(
        'storage-mismatch',
        'kayıtlı dosyalar bu Cloudinary hesabında bulunamadı.',
      );
    }
    const [{ name }] = await this.dataSource.query(
      'SELECT current_database() AS name',
    );
    if (!(await this.storage.claim(`${installationId}:${name}`))) {
      return abort('marker', 'Cloudinary klasörü bu veritabanına ait değil.');
    }

    const listed = await this.storage.list();
    for (const file of listed) {
      if (now - file.modifiedAt.getTime() <= ORPHAN_MAX_AGE) continue;
      if (!(await this.isRecorded(repository, file.key))) {
        report.orphans.push(file.key);
      }
    }
    // Hiçbir şey silinmeden önce toplam aday sayısı denetlenir.
    if (this.exceedsThreshold(report.orphans.length, listed.length)) {
      return abort(
        'threshold',
        `${listed.length} dosyanın ${report.orphans.length} tanesi aday; eşik aşıldı.`,
      );
    }
    if (!report.dryRun) {
      for (const key of report.orphans) {
        // Silmeden hemen önce yeniden sorulur.
        if (await this.isRecorded(repository, key)) continue;
        await this.safely(key, () => this.storage.remove(key));
      }
    }

    await this.findMissing(
      repository,
      own,
      new Set(listed.map((f) => f.key)),
      report,
    );
  }

  private async recordsPresent(
    repository: Repository<TicketAttachment>,
    own: FindOptionsWhere<TicketAttachment>,
  ): Promise<boolean> {
    const sample = await repository.find({
      select: { id: true, storageKey: true },
      where: own,
      order: { createdAt: 'DESC' },
      take: SAMPLE_SIZE,
    });
    for (const { storageKey } of sample) {
      if (await this.storage.exists(storageKey)) return true;
    }
    return !sample.length;
  }

  /** Uzantı farkı bir kaydı gizleyemez. */
  private isRecorded(
    repository: Repository<TicketAttachment>,
    key: string,
  ): Promise<boolean> {
    const stem = key.slice(0, key.lastIndexOf('.'));
    return repository.existsBy({ storageKey: Like(`${stem}.%`) });
  }

  /** Geçersiz eşik ayarında silme yapılmaz. */
  private exceedsThreshold(candidates: number, total: number): boolean {
    if (!candidates) return false;
    const read = (name: string, fallback: number) =>
      Number(this.config.get<string>(name) || fallback);
    const max = read('STORAGE_CLEANUP_MAX_DELETES', DEFAULT_MAX_DELETES);
    const ratio = read(
      'STORAGE_CLEANUP_MAX_DELETE_RATIO',
      DEFAULT_MAX_DELETE_RATIO,
    );
    if (!(max >= 0) || !(ratio > 0 && ratio <= 1)) return true;
    return (
      candidates > max ||
      (candidates > RATIO_FLOOR && candidates / total > ratio)
    );
  }

  private async findMissing(
    repository: Repository<TicketAttachment>,
    own: FindOptionsWhere<TicketAttachment>,
    listed: Set<string>,
    report: CleanupReport,
  ) {
    let confirmations = 0;
    let after = '00000000-0000-0000-0000-000000000000';
    while (confirmations < MAX_CONFIRMATIONS) {
      const batch = await repository.find({
        select: { id: true, storageKey: true },
        where: { ...own, id: MoreThan(after) },
        order: { id: 'ASC' },
        take: 500,
      });
      if (!batch.length) return;
      for (const { id, storageKey } of batch) {
        if (listed.has(storageKey) || confirmations >= MAX_CONFIRMATIONS) {
          continue;
        }
        confirmations++;
        // Listelemeden sonra yüklenmiş olabilir; tek tek doğrulanır.
        const exists = await this.storage.exists(storageKey).catch(() => true);
        if (!exists) report.missing.push(id);
      }
      after = batch[batch.length - 1].id;
    }
  }

  private summarize({ temp, orphans, missing, dryRun }: CleanupReport) {
    if (temp.length || orphans.length) {
      this.logger.warn(
        `Temizlik${dryRun ? ' (dry-run)' : ''}: ${temp.length} geçici, ${orphans.length} sahipsiz dosya.`,
      );
    }
    if (missing.length) {
      this.logger.error(`Dosyası eksik ekler: ${missing.join(', ')}`);
    }
  }

  private async safely(label: string, remove: () => Promise<void>) {
    await remove().catch((error: Error) => {
      this.logger.error(`Dosya silinemedi (${label}): ${error.name}`);
    });
  }
}
