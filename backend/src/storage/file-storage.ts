import { Readable } from 'node:stream';

export interface StoredFile {
  key: string;
  modifiedAt: Date;
}

/**
 * Dosya depolama soyutlaması. Anahtarları depo üretir; kullanıcı girdisi
 * hiçbir zaman anahtar veya yol oluşturmaz.
 */
export abstract class FileStorage {
  /** Yüklemelerin ilk yazıldığı geçici dizin. */
  abstract readonly tempDir: string;
  /** Kuruluma özgü kimlik; geçerli değilse null ve depo temizliği yapılmaz. */
  abstract readonly installationId: string | null;
  /** Bu kurulumun yazdığı ve silebildiği anahtar öneki. */
  abstract readonly namespace: string;
  abstract createKey(companyId: string, mimeType: string): string;
  /** Geçici dosyayı kalıcı depoya yükler; geçici dosyayı silmez. */
  abstract commit(tempPath: string, key: string): Promise<void>;
  abstract remove(key: string): Promise<void>;
  abstract exists(key: string): Promise<boolean>;
  abstract open(
    key: string,
  ): Promise<{ stream: Readable; size?: number } | null>;
  abstract list(): Promise<StoredFile[]>;
  abstract listTemp(): Promise<{ path: string; modifiedAt: Date }[]>;
  abstract removeTemp(path: string): Promise<void>;
  /**
   * Ad alanında sahiplik kaydı yoksa `identity` için oluşturur; kayıt başka
   * bir kimliğe aitse false döner.
   */
  abstract claim(identity: string): Promise<boolean>;
}
