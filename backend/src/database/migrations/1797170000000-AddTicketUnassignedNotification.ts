import { MigrationInterface, QueryRunner } from 'typeorm';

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
];
const ADDED = 'TICKET_UNASSIGNED';
const list = (values: string[]) => values.map((v) => `'${v}'`).join(', ');

export class AddTicketUnassignedNotification1797170000000 implements MigrationInterface {
  name = 'AddTicketUnassignedNotification1797170000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.rebuild(queryRunner, [...WITH_TICKET, ADDED]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Eski enum bu değeri tutamaz; bu bildirim kayıtları silinir.
    await queryRunner.query(
      `DELETE FROM "email_notifications" WHERE "type"::text = '${ADDED}'`,
    );
    await this.rebuild(queryRunner, WITH_TICKET);
  }

  // ALTER TYPE ... ADD VALUE ile eklenen değer aynı transaction'daki CHECK'te
  // kullanılamadığı için enum tipi yeniden oluşturulur.
  private async rebuild(
    queryRunner: QueryRunner,
    withTicket: string[],
  ): Promise<void> {
    const table = 'email_notifications';
    const type = 'notification_type_enum';
    const check = 'chk_email_notifications_ticket';
    await queryRunner.query(
      `ALTER TABLE "${table}" DROP CONSTRAINT "${check}"`,
    );
    await queryRunner.query(`ALTER TYPE "${type}" RENAME TO "${type}_old"`);
    await queryRunner.query(
      `CREATE TYPE "${type}" AS ENUM(${list([...TICKETLESS, ...withTicket])})`,
    );
    await queryRunner.query(
      `ALTER TABLE "${table}" ALTER COLUMN "type" TYPE "${type}" USING "type"::text::"${type}"`,
    );
    await queryRunner.query(`DROP TYPE "${type}_old"`);
    await queryRunner.query(
      `ALTER TABLE "${table}" ADD CONSTRAINT "${check}" CHECK (("type" IN (${list(TICKETLESS)}) AND "ticket_id" IS NULL) OR ("type" IN (${list(withTicket)}) AND "ticket_id" IS NOT NULL))`,
    );
  }
}
