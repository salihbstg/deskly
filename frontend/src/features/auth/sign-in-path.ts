/** Misafirin yeni erişim bağlantısı istediği sayfa. */
export const guestAccessPath = (companyId: string) =>
  `/c/${encodeURIComponent(companyId)}/access`
