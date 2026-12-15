import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLES = [
  ['email_notifications', 'type'],
  ['email_verifications', 'purpose'],
];

/**
 * Hesap bağlantısı istenirken açılmak istenen ticket. Yalnızca yönlendirme
 * ipucudur; yetki vermez, bu yüzden FK yoktur.
 */
export class AddAccountLinkTarget1797240000000 implements MigrationInterface {
  name = 'AddAccountLinkTarget1797240000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, column] of TABLES) {
      await queryRunner.query(`ALTER TABLE "${table}" ADD "target" jsonb`);
      await queryRunner.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT "chk_${table}_target" CHECK ("target" IS NULL OR "${column}" IN ('ACCOUNT_SETUP', 'PASSWORD_RESET'))`,
      );
    }
  }

  /** Bekleyen bağlantılar çalışmaya devam eder, yalnızca hedefi unutur. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table] of TABLES) {
      // Kısıt sütunla birlikte düşer.
      await queryRunner.query(`ALTER TABLE "${table}" DROP COLUMN "target"`);
    }
  }
}
