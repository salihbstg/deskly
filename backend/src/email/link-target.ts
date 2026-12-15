/**
 * Hesap bağlantısıyla taşınan ticket. Serbest URL değildir: yolu istemci kurar,
 * erişimi ticket açılırken backend denetler.
 */
export interface LinkTarget {
  type: 'staff' | 'customer';
  companyId: string;
  ticketId: string;
}
