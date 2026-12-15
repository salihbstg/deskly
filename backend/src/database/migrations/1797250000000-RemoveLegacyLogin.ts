import { MigrationInterface, QueryRunner } from 'typeorm';

/** Bağlantıyla personel/müşteri girişinin ve hiç üretilmeyen kayıt türleri. */
const PURPOSES = ['STAFF_LOGIN', 'CUSTOMER_LOGIN', 'CUSTOMER_REGISTRATION'];
const TYPES = ['STAFF_LOGIN', 'CUSTOMER_LOGIN', 'REGISTRATION_VERIFICATION'];

const KEPT_PURPOSES = [
  'TICKET_CREATION',
  'TICKET_ACCESS',
  'EMAIL_CHANGE',
  'ACCOUNT_SETUP',
  'PASSWORD_RESET',
  'ACCOUNT_EMAIL_CHANGE',
];
const TICKETLESS = [
  'TICKET_VERIFICATION',
  'EMAIL_CHANGE',
  'ACCOUNT_SETUP',
  'PASSWORD_RESET',
  'ACCOUNT_EMAIL_CHANGE',
];
const WITH_TICKET = [
  'TICKET_ACCESS_LINK',
  'TICKET_CREATED',
  'TICKET_ASSIGNED',
  'NEW_MESSAGE',
  'STATUS_CHANGED',
  'TICKET_UNASSIGNED',
];
const COMPANYLESS = ['ACCOUNT_SETUP', 'PASSWORD_RESET', 'ACCOUNT_EMAIL_CHANGE'];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * Eski giriş kayıtlarını, oturumlarını ve enum değerlerini siler. Hesaplar,
 * üyelikler, hesap ve misafir oturumları değişmez. `auth_sessions` sütunları ve
 * `session_subject_enum` korunur.
 */
export class RemoveLegacyLogin1797250000000 implements MigrationInterface {
  name = 'RemoveLegacyLogin1797250000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Refresh token'lar oturumla birlikte silinir (cascade).
    await queryRunner.query(
      `DELETE FROM "auth_sessions" WHERE "subject_type" IN ('STAFF', 'CUSTOMER')`,
    );
    await queryRunner.query(
      `DELETE FROM "email_notifications" WHERE "type" IN (${list(TYPES)})`,
    );
    await queryRunner.query(
      `DELETE FROM "email_verifications" WHERE "purpose" IN (${list(PURPOSES)})`,
    );
    await this.rebuild(queryRunner, KEPT_PURPOSES, TICKETLESS);
  }

  /** Enum değerleri geri gelir; silinen kayıtlar ve oturumlar gelmez. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.rebuild(
      queryRunner,
      [...KEPT_PURPOSES, ...PURPOSES],
      [...TICKETLESS, ...TYPES],
    );
  }

  private async rebuild(
    queryRunner: QueryRunner,
    purposes: string[],
    ticketless: string[],
  ): Promise<void> {
    // Enum sütununa bakan kısıtlar tip değişirken kaldırılır.
    const checks: [string, string, string][] = [
      [
        'email_notifications',
        'chk_email_notifications_ticket',
        `("type" IN (${list(ticketless)}) AND "ticket_id" IS NULL) OR ("type" IN (${list(WITH_TICKET)}) AND "ticket_id" IS NOT NULL)`,
      ],
      [
        'email_notifications',
        'chk_email_notifications_company',
        `("type" IN (${list(COMPANYLESS)})) = ("company_id" IS NULL)`,
      ],
      [
        'email_notifications',
        'chk_email_notifications_account',
        `("type" = 'ACCOUNT_EMAIL_CHANGE') = ("account_id" IS NOT NULL)`,
      ],
      [
        'email_notifications',
        'chk_email_notifications_target',
        `"target" IS NULL OR "type" IN ('ACCOUNT_SETUP', 'PASSWORD_RESET')`,
      ],
      [
        'email_verifications',
        'chk_email_verifications_ticket',
        `("purpose" = 'TICKET_ACCESS') = ("ticket_id" IS NOT NULL)`,
      ],
      [
        'email_verifications',
        'chk_email_verifications_company',
        `("purpose" IN (${list(COMPANYLESS)})) = ("company_id" IS NULL)`,
      ],
      [
        'email_verifications',
        'chk_email_verifications_account',
        `("purpose" = 'ACCOUNT_EMAIL_CHANGE') = ("account_id" IS NOT NULL)`,
      ],
      [
        'email_verifications',
        'chk_email_verifications_target',
        `"target" IS NULL OR "purpose" IN ('ACCOUNT_SETUP', 'PASSWORD_RESET')`,
      ],
    ];
    for (const [table, name] of checks) {
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP CONSTRAINT "${name}"`,
      );
    }
    await this.replaceEnum(
      queryRunner,
      'email_verifications',
      'purpose',
      'verification_purpose_enum',
      purposes,
    );
    await this.replaceEnum(
      queryRunner,
      'email_notifications',
      'type',
      'notification_type_enum',
      [...ticketless, ...WITH_TICKET],
    );
    for (const [table, name, expression] of checks) {
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" CHECK (${expression})`,
      );
    }
  }

  private async replaceEnum(
    queryRunner: QueryRunner,
    table: string,
    column: string,
    type: string,
    values: string[],
  ): Promise<void> {
    await queryRunner.query(`ALTER TYPE "${type}" RENAME TO "${type}_old"`);
    await queryRunner.query(`CREATE TYPE "${type}" AS ENUM(${list(values)})`);
    await queryRunner.query(
      `ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE "${type}" USING "${column}"::text::"${type}"`,
    );
    await queryRunner.query(`DROP TYPE "${type}_old"`);
  }
}
