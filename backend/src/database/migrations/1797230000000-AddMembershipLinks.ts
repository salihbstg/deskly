import { MigrationInterface, QueryRunner } from 'typeorm';

const PURPOSES = [
  'TICKET_CREATION',
  'TICKET_ACCESS',
  'CUSTOMER_REGISTRATION',
  'STAFF_LOGIN',
  'CUSTOMER_LOGIN',
  'EMAIL_CHANGE',
  'ACCOUNT_SETUP',
  'PASSWORD_RESET',
];
const TICKETLESS = [
  'TICKET_VERIFICATION',
  'REGISTRATION_VERIFICATION',
  'STAFF_LOGIN',
  'CUSTOMER_LOGIN',
  'EMAIL_CHANGE',
  'ACCOUNT_SETUP',
  'PASSWORD_RESET',
];
const WITH_TICKET = [
  'TICKET_ACCESS_LINK',
  'TICKET_CREATED',
  'TICKET_ASSIGNED',
  'NEW_MESSAGE',
  'STATUS_CHANGED',
  'TICKET_UNASSIGNED',
];
const COMPANYLESS = ['ACCOUNT_SETUP', 'PASSWORD_RESET'];
const CHANGE = 'ACCOUNT_EMAIL_CHANGE';
/** TypeORM'un entity'lerden ürettiği FK adları. */
const FOREIGN_KEYS: Record<string, string> = {
  users: 'FK_a6132610e59f1890e60780d660d',
  customers: 'FK_48865c51cc2cd4796738f44e3ff',
  email_notifications: 'FK_1b6e9b48564c4f285e98167c552',
  email_verifications: 'FK_1bc6f9e07048291e179a8725427',
};
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * Müşteri üyeliğinin hesaba bağı, onay reddi, bağlam başına son kullanım ve
 * hesap e-postası değişikliği. Mevcut satırlar bağlanmaz veya değişmez.
 */
export class AddMembershipLinks1797230000000 implements MigrationInterface {
  name = 'AddMembershipLinks1797230000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "accounts" ADD CONSTRAINT "uq_accounts_id_email" UNIQUE ("id", "email")`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "claim_declined_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" ADD "account_id" uuid, ADD "claim_declined_at" TIMESTAMP WITH TIME ZONE`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" ADD CONSTRAINT "uq_customers_company_account" UNIQUE ("company_id", "account_id")`,
    );
    for (const table of ['users', 'customers']) {
      await queryRunner.query(
        `CREATE INDEX "idx_${table}_account" ON "${table}" ("account_id")`,
      );
      await queryRunner.query(
        `CREATE INDEX "idx_${table}_email" ON "${table}" ("email")`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${FOREIGN_KEYS[table]}" FOREIGN KEY ("account_id", "email") REFERENCES "accounts"("id","email") ON DELETE RESTRICT ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED`,
      );
    }
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD "staff_last_used_at" TIMESTAMP WITH TIME ZONE, ADD "customer_last_used_at" TIMESTAMP WITH TIME ZONE`,
    );

    await this.rebuild(
      queryRunner,
      [...PURPOSES, CHANGE],
      [...TICKETLESS, CHANGE],
      [...COMPANYLESS, CHANGE],
    );
    for (const [table, column] of [
      ['email_notifications', 'type'],
      ['email_verifications', 'purpose'],
    ]) {
      await queryRunner.query(`ALTER TABLE "${table}" ADD "account_id" uuid`);
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "${FOREIGN_KEYS[table]}" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
      );
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "chk_${table}_account" CHECK (("${column}" = '${CHANGE}') = ("account_id" IS NOT NULL))`,
      );
    }
  }

  /**
   * Müşteri bağları, redler ve bekleyen hesap e-postası değişiklikleri
   * kaybolur. Değişmiş adresler satırlarda kalır; magic link ile giriş sürer.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['email_notifications', 'email_verifications']) {
      await queryRunner.query(
        `DELETE FROM "${table}" WHERE "account_id" IS NOT NULL`,
      );
      // Kısıtlar sütunla birlikte düşer.
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP COLUMN "account_id"`,
      );
    }
    await this.rebuild(queryRunner, PURPOSES, TICKETLESS, COMPANYLESS);
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" DROP COLUMN "staff_last_used_at", DROP COLUMN "customer_last_used_at"`,
    );
    for (const table of ['users', 'customers']) {
      await queryRunner.query(
        `ALTER TABLE "${table}" DROP CONSTRAINT "${FOREIGN_KEYS[table]}"`,
      );
      await queryRunner.query(`DROP INDEX "idx_${table}_account"`);
      await queryRunner.query(`DROP INDEX "idx_${table}_email"`);
    }
    await queryRunner.query(
      `ALTER TABLE "users" DROP COLUMN "claim_declined_at"`,
    );
    // Unique kısıtı sütunla birlikte düşer.
    await queryRunner.query(
      `ALTER TABLE "customers" DROP COLUMN "account_id", DROP COLUMN "claim_declined_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "accounts" DROP CONSTRAINT "uq_accounts_id_email"`,
    );
  }

  // Enum tipleri yeniden oluşturulur: ADD VALUE ile eklenen değer aynı
  // transaction'daki CHECK'te kullanılamaz (bkz. AddAccounts).
  private async rebuild(
    queryRunner: QueryRunner,
    purposes: string[],
    ticketless: string[],
    companyless: string[],
  ): Promise<void> {
    const checks: [string, string, string][] = [
      [
        'email_notifications',
        'chk_email_notifications_ticket',
        `("type" IN (${list(ticketless)}) AND "ticket_id" IS NULL) OR ("type" IN (${list(WITH_TICKET)}) AND "ticket_id" IS NOT NULL)`,
      ],
      [
        'email_notifications',
        'chk_email_notifications_company',
        `("type" IN (${list(companyless)})) = ("company_id" IS NULL)`,
      ],
      [
        'email_verifications',
        'chk_email_verifications_ticket',
        `("purpose" = 'TICKET_ACCESS') = ("ticket_id" IS NOT NULL)`,
      ],
      [
        'email_verifications',
        'chk_email_verifications_company',
        `("purpose" IN (${list(companyless)})) = ("company_id" IS NULL)`,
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
