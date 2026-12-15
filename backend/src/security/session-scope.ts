import { IsNull, MoreThan } from 'typeorm';
import { SessionSubject } from './enums/session-subject.enum.js';

export type SessionType = 'staff' | 'customer' | 'guest' | 'account';

export const SESSION_TYPES: SessionType[] = [
  'staff',
  'customer',
  'guest',
  'account',
];

export const SESSION_SUBJECTS: Record<SessionType, SessionSubject> = {
  staff: SessionSubject.STAFF,
  customer: SessionSubject.CUSTOMER,
  guest: SessionSubject.GUEST,
  account: SessionSubject.ACCOUNT,
};

const SUBJECT_COLUMNS = {
  staff: 'userId',
  customer: 'customerId',
  guest: 'ticketId',
  account: 'accountId',
} as const;

/** Özneye ait, iptal edilmemiş ve süresi dolmamış oturum koşulu. */
export function liveSession({
  type,
  companyId,
  sub,
}: {
  type: SessionType;
  /** Hesap oturumunun şirketi yoktur. */
  companyId: string | null;
  sub: string;
}) {
  const now = new Date();
  return {
    companyId: companyId ?? IsNull(),
    subjectType: SESSION_SUBJECTS[type],
    [SUBJECT_COLUMNS[type]]: sub,
    revokedAt: IsNull(),
    idleExpiresAt: MoreThan(now),
    absoluteExpiresAt: MoreThan(now),
  };
}
