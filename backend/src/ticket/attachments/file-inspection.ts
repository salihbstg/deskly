export const MAX_FILES = 3;
/** 10 MB (ondalık): Cloudinary plan sınırını aşmayacak güvenli değer. */
export const MAX_FILE_BYTES = 10_000_000;
/**
 * Ticket'ın (ve tek isteğin) toplam sınırı. DB'deki size_bytes CHECK kısıtı
 * bilinçli olarak bu üst değerde kalır; tek dosya sınırı uygulamadadır.
 */
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const PDF = Buffer.from('%PDF-');

const EXTENSIONS: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  txt: 'text/plain',
  pdf: 'application/pdf',
};

const startsWith = (data: Buffer, magic: Buffer) =>
  data.subarray(0, magic.length).equals(magic);

const isText = (data: Buffer) => {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(data);
    // Sekme, satır sonu ve sayfa sonu dışındaki kontrol karakterleri ikilidir.
    // eslint-disable-next-line no-control-regex
    return !/[\u0000-\u0008\u000b\u000e-\u001f\u007f]/.test(text);
  } catch {
    return false;
  }
};

const detect = (data: Buffer): string | null => {
  if (startsWith(data, PNG)) {
    return data.subarray(12, 16).toString('latin1') === 'IHDR'
      ? 'image/png'
      : null;
  }
  if (startsWith(data, JPEG)) return 'image/jpeg';
  if (startsWith(data, PDF)) return 'application/pdf';
  return isText(data) ? 'text/plain' : null;
};

/** Yalnızca görüntüleme içindir; diskte yol oluşturmak için kullanılmaz. */
export function sanitizeFileName(original: string): string {
  const name = original
    .split(/[/\\]/)
    .pop()!
    .normalize('NFC')
    // Kontrol ve yön değiştirme karakterleri.
    .replace(/[\p{Cc}‎‏‪-‮⁦-⁩]/gu, '')
    .trim()
    .replace(/^\.+/, '');
  const points = Array.from(name);
  if (points.length <= 255) return name;
  const extension = /\.[^.]{1,10}$/.exec(name)?.[0] ?? '';
  return points.slice(0, 255 - extension.length).join('') + extension;
}

/** İçerikten tespit edilen tür, uzantı ve bildirilen tür uyuşmalıdır. */
export function inspectFile(
  data: Buffer,
  fileName: string,
  declaredType: string,
): string | null {
  const extension = /\.([^.]+)$/.exec(fileName)?.[1].toLowerCase() ?? '';
  const type = data.length ? detect(data) : null;
  if (!type || EXTENSIONS[extension] !== type) return null;
  const declared = declaredType.split(';')[0].trim().toLowerCase();
  const generic = declared === '' || declared === 'application/octet-stream';
  return generic || declared === type ? type : null;
}
