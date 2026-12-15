import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Personel üyeliğinin doğrulanmış hesaba bağı. Mevcut satırlar bağlanmaz:
 * sütun boş başlar, yalnızca yeni şirket kaydı ve (A4) kişinin onayı doldurur.
 */
export class AddUserAccount1797220000000 implements MigrationInterface {
  name = 'AddUserAccount1797220000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD "account_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "uq_users_company_account" UNIQUE ("company_id", "account_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "FK_17a709b8b6146c491e6615c29d7" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  /** Bağlar kaybolur; şirketler ve kullanıcılar etkilenmez. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    // Kısıtlar sütunla birlikte düşer.
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "account_id"`);
  }
}
