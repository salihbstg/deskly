import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTicketCreatedAtIndex1797180000000 implements MigrationInterface {
  name = 'AddTicketCreatedAtIndex1797180000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Varsayılan ticket listesi ve oluşturulma tarihi aralığı.
    await queryRunner.query(
      `CREATE INDEX "idx_tickets_company_created" ON "tickets" ("company_id", "created_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."idx_tickets_company_created"`,
    );
  }
}
