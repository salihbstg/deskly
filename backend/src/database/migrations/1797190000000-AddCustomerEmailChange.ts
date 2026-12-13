import { MigrationInterface, QueryRunner } from 'typeorm';

const PURPOSES = [
  'TICKET_CREATION',
  'TICKET_ACCESS',
  'CUSTOMER_REGISTRATION',
  'STAFF_LOGIN',
  'CUSTOMER_LOGIN',
];
const TICKETLESS = [
  'TICKET_VERIFICATION',
  'REGISTRATION_VERIFICATION',
  'STAFF_LOGIN',
  'CUSTOMER_LOGIN',
];
const WITH_TICKET = [
  'TICKET_ACCESS_LINK',
  'TICKET_CREATED',
  'TICKET_ASSIGNED',
  'NEW_MESSAGE',
  'STATUS_CHANGED',
  'TICKET_UNASSIGNED',
];
const ADDED = 'EMAIL_CHANGE';
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

export class AddCustomerEmailChange1797190000000 implements MigrationInterface {
  name = 'AddCustomerEmailChange1797190000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "customers" ADD "pending_email" character varying(254), ADD "session_version" integer NOT NULL DEFAULT 0`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" ADD CONSTRAINT "chk_customers_pending_email" CHECK ("pending_email" IS NULL OR "pending_email" = lower(btrim("pending_email")))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_customers_company_pending_email" ON "customers" ("company_id", "pending_email") WHERE "pending_email" IS NOT NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "tickets" ADD "access_version" integer NOT NULL DEFAULT 0`,
    );
    await this.rebuild(
      queryRunner,
      [...PURPOSES, ADDED],
      [...TICKETLESS, ADDED],
    );
  }

  /**
   * Bekleyen adres değişiklikleri kaybolur; sürüm sütunları düştüğü için iptal
   * edilmiş JWT'ler süreleri dolana kadar yeniden geçerli olur.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    // Eski enum bu değeri tutamaz; bu geçici kayıtlar silinir.
    await queryRunner.query(
      `DELETE FROM "email_notifications" WHERE "type"::text = '${ADDED}'`,
    );
    await queryRunner.query(
      `DELETE FROM "email_verifications" WHERE "purpose"::text = '${ADDED}'`,
    );
    await this.rebuild(queryRunner, PURPOSES, TICKETLESS);
    await queryRunner.query(
      `ALTER TABLE "tickets" DROP COLUMN "access_version"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."uq_customers_company_pending_email"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" DROP CONSTRAINT "chk_customers_pending_email"`,
    );
    await queryRunner.query(
      `ALTER TABLE "customers" DROP COLUMN "session_version", DROP COLUMN "pending_email"`,
    );
  }

  // ALTER TYPE ... ADD VALUE ile eklenen değer aynı transaction'daki CHECK'te
  // kullanılamadığı için enum tipleri yeniden oluşturulur.
  private async rebuild(
    queryRunner: QueryRunner,
    purposes: string[],
    ticketless: string[],
  ): Promise<void> {
    const check = 'chk_email_notifications_ticket';
    const verificationCheck = 'chk_email_verifications_ticket';
    await queryRunner.query(
      `ALTER TABLE "email_notifications" DROP CONSTRAINT "${check}"`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verifications" DROP CONSTRAINT "${verificationCheck}"`,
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
