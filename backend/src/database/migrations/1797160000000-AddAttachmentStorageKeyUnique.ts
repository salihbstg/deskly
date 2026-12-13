import { MigrationInterface, QueryRunner } from 'typeorm';

/** İki ek kaydı aynı dosyayı gösteremez; temizlik işi anahtarla arama yapar. */
export class AddAttachmentStorageKeyUnique1797160000000 implements MigrationInterface {
  name = 'AddAttachmentStorageKeyUnique1797160000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ticket_attachments" ADD CONSTRAINT "uq_ticket_attachments_storage_key" UNIQUE ("storage_key")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "ticket_attachments" DROP CONSTRAINT "uq_ticket_attachments_storage_key"`,
    );
  }
}
