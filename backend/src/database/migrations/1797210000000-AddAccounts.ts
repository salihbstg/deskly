import { MigrationInterface, QueryRunner } from 'typeorm';

const PURPOSES = [
  'TICKET_CREATION',
  'TICKET_ACCESS',
  'CUSTOMER_REGISTRATION',
  'STAFF_LOGIN',
  'CUSTOMER_LOGIN',
  'EMAIL_CHANGE',
];
const TICKETLESS = [
  'TICKET_VERIFICATION',
  'REGISTRATION_VERIFICATION',
  'STAFF_LOGIN',
  'CUSTOMER_LOGIN',
  'EMAIL_CHANGE',
];
const WITH_TICKET = [
  'TICKET_ACCESS_LINK',
  'TICKET_CREATED',
  'TICKET_ASSIGNED',
  'NEW_MESSAGE',
  'STATUS_CHANGED',
  'TICKET_UNASSIGNED',
];
const ACCOUNT = ['ACCOUNT_SETUP', 'PASSWORD_RESET'];
const SUBJECTS = ['STAFF', 'CUSTOMER', 'GUEST'];
const SUBJECT_CHECK = `("subject_type" = 'STAFF') = ("user_id" IS NOT NULL) AND ("subject_type" = 'CUSTOMER') = ("customer_id" IS NOT NULL) AND ("subject_type" = 'GUEST') = ("ticket_id" IS NOT NULL)`;
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

/**
 * Sistem genelindeki hesaplar. Mevcut satırlara dokunmaz: hiçbir kullanıcı ya
 * da müşteri hesaba çevrilmez veya bağlanmaz.
 */
export class AddAccounts1797210000000 implements MigrationInterface {
  name = 'AddAccounts1797210000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "accounts" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying(254) NOT NULL, "password_hash" character varying(255) NOT NULL, "email_verified_at" TIMESTAMP WITH TIME ZONE NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_accounts_email" UNIQUE ("email"), CONSTRAINT "chk_accounts_email" CHECK ("email" = lower(btrim("email"))), CONSTRAINT "PK_5a7a02c20412299d198e097a8fe" PRIMARY KEY ("id"))`,
    );
    await this.rebuild(
      queryRunner,
      [...PURPOSES, ...ACCOUNT],
      [...TICKETLESS, ...ACCOUNT],
      [...SUBJECTS, 'ACCOUNT'],
    );

    await queryRunner.query(
      `ALTER TABLE "email_notifications" ALTER COLUMN "company_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verifications" ALTER COLUMN "company_id" DROP NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ALTER COLUMN "company_id" DROP NOT NULL, ADD "account_id" uuid`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD CONSTRAINT "FK_e2f49e419f7c78c8ac041f6fd27" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_auth_sessions_account" ON "auth_sessions" ("account_id")`,
    );

    // Şirketsiz satır yalnızca hesap kayıtlarında olabilir.
    await queryRunner.query(
      `ALTER TABLE "email_notifications" ADD CONSTRAINT "chk_email_notifications_company" CHECK (("type" IN (${list(ACCOUNT)})) = ("company_id" IS NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verifications" ADD CONSTRAINT "chk_email_verifications_company" CHECK (("purpose" IN (${list(ACCOUNT)})) = ("company_id" IS NULL))`,
    );
    await this.addSubjectCheck(
      queryRunner,
      `${SUBJECT_CHECK} AND ("subject_type" = 'ACCOUNT') = ("account_id" IS NOT NULL) AND ("subject_type" = 'ACCOUNT') = ("company_id" IS NULL)`,
    );
  }

  /**
   * Hesaplar (parola özetleri), hesap oturumları ve bekleyen hesap bağlantıları
   * silinir; şirket verileri ve magic link girişleri etkilenmez.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM "auth_sessions" WHERE "account_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `DELETE FROM "email_notifications" WHERE "company_id" IS NULL`,
    );
    await queryRunner.query(
      `DELETE FROM "email_verifications" WHERE "company_id" IS NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_notifications" DROP CONSTRAINT "chk_email_notifications_company"`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verifications" DROP CONSTRAINT "chk_email_verifications_company"`,
    );
    await this.rebuild(queryRunner, PURPOSES, TICKETLESS, SUBJECTS);
    // Kısıt ve index sütunla birlikte düşer.
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" DROP COLUMN "account_id", ALTER COLUMN "company_id" SET NOT NULL`,
    );
    await this.addSubjectCheck(queryRunner, SUBJECT_CHECK);
    await queryRunner.query(
      `ALTER TABLE "email_notifications" ALTER COLUMN "company_id" SET NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verifications" ALTER COLUMN "company_id" SET NOT NULL`,
    );
    await queryRunner.query(`DROP TABLE "accounts"`);
  }

  private async addSubjectCheck(
    queryRunner: QueryRunner,
    expression: string,
  ): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD CONSTRAINT "chk_auth_sessions_subject" CHECK (${expression})`,
    );
  }

  // ADD VALUE ile eklenen değer aynı transaction'daki CHECK'te kullanılamadığı
  // için enum tipleri yeniden oluşturulur (bkz. AddCustomerEmailChange).
  // chk_auth_sessions_subject burada düşürülür, çağıran yeniden ekler.
  private async rebuild(
    queryRunner: QueryRunner,
    purposes: string[],
    ticketless: string[],
    subjects: string[],
  ): Promise<void> {
    const check = 'chk_email_notifications_ticket';
    const verificationCheck = 'chk_email_verifications_ticket';
    await queryRunner.query(
      `ALTER TABLE "email_notifications" DROP CONSTRAINT "${check}"`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verifications" DROP CONSTRAINT "${verificationCheck}"`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" DROP CONSTRAINT "chk_auth_sessions_subject"`,
    );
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
    await this.replaceEnum(
      queryRunner,
      'auth_sessions',
      'subject_type',
      'session_subject_enum',
      subjects,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verifications" ADD CONSTRAINT "${verificationCheck}" CHECK (("purpose" = 'TICKET_ACCESS') = ("ticket_id" IS NOT NULL))`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_notifications" ADD CONSTRAINT "${check}" CHECK (("type" IN (${list(ticketless)}) AND "ticket_id" IS NULL) OR ("type" IN (${list(WITH_TICKET)}) AND "ticket_id" IS NOT NULL))`,
    );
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
