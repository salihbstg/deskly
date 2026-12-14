/** backend/src/ticket/attachments/file-inspection.ts ile aynı sınırlar. */
export const MAX_FILES = 3
export const MAX_FILE_BYTES = 10_000_000
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024
const EXTENSIONS = ['png', 'jpg', 'jpeg', 'pdf', 'txt']

export const ACCEPT = EXTENSIONS.map((extension) => `.${extension}`).join(',')

/** Ön kontroldür; dosya içeriğini backend doğrular. */
export function attachmentError(files: File[]): string | null {
  if (files.length > MAX_FILES) {
    return `En fazla ${MAX_FILES} dosya ekleyebilirsiniz.`
  }
  for (const file of files) {
    const extension = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase()
    if (!extension || !EXTENSIONS.includes(extension)) {
      return `${file.name}: yalnızca PNG, JPEG, PDF ve TXT eklenebilir.`
    }
    if (file.size === 0) return `${file.name}: dosya boş.`
    if (file.size > MAX_FILE_BYTES) {
      return `${file.name}: dosya 10 MB'tan büyük olamaz.`
    }
  }
  const total = files.reduce((sum, file) => sum + file.size, 0)
  return total > MAX_TOTAL_BYTES
    ? 'Dosyaların toplamı 20 MiB sınırını aşıyor.'
    : null
}
