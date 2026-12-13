/** Kırpar ve locale'den bağımsız küçük harfe çevirir. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** class-transformer @Transform için; string olmayan değer doğrulamaya bırakılır. */
export const toNormalizedEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? normalizeEmail(value) : value;
