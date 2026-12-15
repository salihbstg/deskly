import { UserRole } from '../user/enums/user-role.enum.js';

/** Personel ve müşteride `accountId`, token'ın türediği hesaptır. */
export type AuthContext = { accountId?: string } & (
  | { type: 'staff'; id: string; companyId: string; role: UserRole }
  | { type: 'customer'; id: string; companyId: string }
  // Misafirin hesabı yoktur; id, erişebildiği tek ticket'tır.
  | { type: 'guest'; id: string; companyId: string; ticketId: string }
);

export type RequesterContext = Exclude<AuthContext, { type: 'staff' }>;

/** Hesap oturumundan seçilen üyelik için verilen token. */
export interface JwtPayload {
  sub: string;
  companyId: string;
  type: 'staff' | 'customer';
  /** Müşteri oturum sürümü; yoksa 0 sayılır. */
  ver?: number;
  /** Sunucudaki hesap oturumu; iptal edilirse token da geçmez. */
  sid: string;
}

export interface GuestJwtPayload {
  sub: string;
  companyId: string;
  type: 'guest';
  ticketId: string;
  /** Ticket erişim sürümü; yoksa 0 sayılır. */
  ver?: number;
  sid: string;
}

/** Sistem genelindeki hesap; şirkete ait hiçbir veriye erişim vermez. */
export interface AccountJwtPayload {
  sub: string;
  type: 'account';
  sid: string;
}

/** Yalnızca @Accounts() route'larında `request.auth` olur. */
export interface AccountContext {
  type: 'account';
  id: string;
}
