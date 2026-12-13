import { MigrationInterface, QueryRunner } from 'typeorm';

const PURPOSES = ['TICKET_CREATION', 'TICKET_ACCESS', 'CUSTOMER_REGISTRATION'];
const TYPES = [
  'TICKET_VERIFICATION',
  'REGISTRATION_VERIFICATION',
  'TICKET_ACCESS_LINK',
  'TICKET_CREATED',
  'TICKET_ASSIGNED',
  'NEW_MESSAGE',
  'STATUS_CHANGED',
];
const LOGIN = ['STAFF_LOGIN', 'CUSTOMER_LOGIN'];
const TICKETLESS = ['TICKET_VERIFICATION', 'REGISTRATION_VERIFICATION'];
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

export class AddLoginPurposes1797150000000 implements MigrationInterface {
  name = 'AddLoginPurposes1797150000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.rebuild(
      queryRunner,
      [...PURPOSES, ...LOGIN],
      [...TYPES, ...LOGIN],
      [...TICKETLESS, ...LOGIN],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Eski enum giriş değerlerini tutamaz; bu geçici kayıtlar silinir.
    await queryRunner.query(
      `DELETE FROM "email_notifications" WHERE "type"::text IN (${list(LOGIN)})`,
    );
    await queryRunner.query(
      `DELETE FROM "email_verifications" WHERE "purpose"::text IN (${list(LOGIN)})`,
    );
    await this.rebuild(queryRunner, PURPOSES, TYPES, TICKETLESS);
  }

  // ALTER TYPE ... ADD VALUE ile eklenen değer aynı transaction'da
  // kullanılamadığı için enum tipleri yeniden oluşturulur.
  private async rebuild(
    queryRunner: QueryRunner,
    purposes: string[],
    types: string[],
    ticketless: string[],
  ): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "email_notifications" DROP CONSTRAINT "chk_email_notifications_ticket"`,
    );
    await queryRunner.query(
      `ALTER TABLE "email_verifications" DROP CONSTRAINT "chk_email_verifications_ticket"`,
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
      types,
    );

    await queryRunner.query(
      `ALTER TABLE "email_verifications" ADD CONSTRAINT "chk_email_verifications_ticket" CHECK (("purpose" = 'TICKET_ACCESS') = ("ticket_id" IS NOT NULL))`,
    );
    const withTicket = types.filter((t) => !ticketless.includes(t));
    await queryRunner.query(
      `ALTER TABLE "email_notifications" ADD CONSTRAINT "chk_email_notifications_ticket" CHECK (("type" IN (${list(ticketless)}) AND "ticket_id" IS NULL) OR ("type" IN (${list(withTicket)}) AND "ticket_id" IS NOT NULL))`,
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
