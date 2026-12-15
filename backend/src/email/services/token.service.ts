import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import type { LinkTarget } from '../link-target.js';
import { EmailVerification } from '../entities/email-verification.entity.js';
import { VerificationPurpose } from '../enums/verification-purpose.enum.js';

export const TOKEN_TTL_MS: Record<VerificationPurpose, number> = {
  TICKET_CREATION: 30 * 60_000,
  CUSTOMER_REGISTRATION: 30 * 60_000,
  TICKET_ACCESS: 7 * 24 * 60 * 60_000,
  STAFF_LOGIN: 15 * 60_000,
  CUSTOMER_LOGIN: 15 * 60_000,
  EMAIL_CHANGE: 24 * 60 * 60_000,
  ACCOUNT_SETUP: 30 * 60_000,
  PASSWORD_RESET: 30 * 60_000,
  ACCOUNT_EMAIL_CHANGE: 30 * 60_000,
};

export const hashToken = (raw: string) =>
  createHash('sha256').update(raw).digest('hex');

export interface TokenScope {
  /** Yalnızca hesap token'larında null. */
  companyId: string | null;
  email: string;
  purpose: VerificationPurpose;
  ticketId: string | null;
  /** Yalnızca ACCOUNT_EMAIL_CHANGE. */
  accountId?: string | null;
  target?: LinkTarget | null;
}

/**
 * Okunan token. Şirket amaçlarında companyId doludur (CHECK kısıtı); hesap
 * amaçlarını okuyan kod yalnızca email kullanır.
 */
type ReadToken = Omit<TokenScope, 'purpose' | 'companyId'> & {
  companyId: string;
};

/** Parametre $1 şirkettir; hesap token'larında NULL olarak eşleşir. */
const inCompany = (companyId: string | null) =>
  companyId === null
    ? 'company_id IS NULL AND $1::uuid IS NULL'
    : 'company_id = $1';

/** Token üretme, saklama, tüketme ve geçersizleştirme. Ham token saklanmaz. */
@Injectable()
export class TokenService {
  async issue(manager: EntityManager, scope: TokenScope) {
    const raw = randomBytes(32).toString('base64url');
    const record = await manager.save(EmailVerification, {
      ...scope,
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + TOKEN_TTL_MS[scope.purpose]),
    });
    return { id: record.id, raw };
  }

  /**
   * Token'ı tüketmeden geçerliliğini okur. Yalnızca ön eleme içindir; yetki
   * `consume` ile kazanılır.
   */
  async peek(
    manager: EntityManager,
    raw: string,
    purpose: VerificationPurpose,
  ): Promise<ReadToken | null> {
    const [row] = await manager.query(
      `SELECT company_id, email, ticket_id, account_id, target FROM email_verifications
       WHERE token_hash = $1 AND purpose = $2
         AND consumed_at IS NULL AND expires_at > now()`,
      [hashToken(raw), purpose],
    );
    return row
      ? {
          companyId: row.company_id,
          email: row.email,
          ticketId: row.ticket_id,
          accountId: row.account_id,
          target: row.target as LinkTarget | null,
        }
      : null;
  }

  /** Tek koşullu UPDATE: eşzamanlı kullanımlardan yalnızca biri satır alır. */
  async consume(
    manager: EntityManager,
    raw: string,
    purpose: VerificationPurpose,
  ): Promise<ReadToken | null> {
    const result = await manager
      .createQueryBuilder()
      .update(EmailVerification)
      .set({ consumedAt: () => 'now()' })
      // now() transaction'ın başladığı andır: ondan sonra eşzamanlı bir işlemin
      // geçersiz kıldığı token yine geçerli görünürdü.
      .where(
        'token_hash = :hash AND purpose = :purpose AND consumed_at IS NULL AND expires_at > clock_timestamp()',
        { hash: hashToken(raw), purpose },
      )
      .returning('company_id, email, ticket_id, account_id, target')
      .execute();
    const row = (result.raw as Array<Record<string, any>>)[0];
    return row
      ? {
          companyId: row.company_id,
          email: row.email,
          ticketId: row.ticket_id,
          accountId: row.account_id,
          target: row.target as LinkTarget | null,
        }
      : null;
  }

  /**
   * Adrese ait kullanılmamış token'ların süresini bitirir. `clock_timestamp`:
   * transaction başladıktan sonra üretilen token da `expires_at > created_at`
   * kısıtını bozmaz.
   */
  async expireAll(
    manager: EntityManager,
    companyId: string | null,
    emails: string[],
    purposes: VerificationPurpose[],
  ): Promise<void> {
    await manager.query(
      `UPDATE email_verifications
       SET expires_at = clock_timestamp(), updated_at = now()
       WHERE ${inCompany(companyId)} AND email = ANY($2) AND purpose::text = ANY($3)
         AND consumed_at IS NULL AND expires_at > now()`,
      [companyId, emails, purposes],
    );
  }

  /** Hesabın bekleyen e-posta değişikliği bağlantılarını düşürür. */
  async expireAccountChange(
    manager: EntityManager,
    accountId: string,
  ): Promise<void> {
    await manager.query(
      `UPDATE email_verifications
       SET expires_at = clock_timestamp(), updated_at = now()
       WHERE account_id = $1 AND consumed_at IS NULL AND expires_at > now()`,
      [accountId],
    );
  }

  /** Aynı kapsamdaki daha eski, kullanılmamış token'ların süresini bitirir. */
  async expireOlder(
    manager: EntityManager,
    newerId: string,
    scope: TokenScope,
  ): Promise<void> {
    await manager.query(
      `UPDATE email_verifications SET expires_at = now(), updated_at = now()
       WHERE ${inCompany(scope.companyId)} AND email = $2 AND purpose = $3
         AND ticket_id IS NOT DISTINCT FROM $4
         AND consumed_at IS NULL AND expires_at > now()
         AND created_at < (SELECT created_at FROM email_verifications WHERE id = $5)`,
      [scope.companyId, scope.email, scope.purpose, scope.ticketId, newerId],
    );
  }
}
