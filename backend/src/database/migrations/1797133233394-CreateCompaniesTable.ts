import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateCompaniesTable1797133233394 implements MigrationInterface {
    name = 'CreateCompaniesTable1797133233394'
    
    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
        await queryRunner.query(`CREATE TYPE "public"."companies_customer_access_mode_enum" AS ENUM('RESTRICTED', 'OPEN', 'SITE_ACCOUNT')`);
        await queryRunner.query(`CREATE TABLE "companies" (
            "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
             "name" character varying(150) NOT NULL,
              "is_active" boolean NOT NULL DEFAULT true,
               "customer_access_mode" "public"."companies_customer_access_mode_enum" NOT NULL DEFAULT 'RESTRICTED',
                "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
                 CONSTRAINT "PK_d4bc3e82a314fa9e29f652c2c22" PRIMARY KEY ("id"))`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE "companies"`);
        await queryRunner.query(`DROP TYPE "public"."companies_customer_access_mode_enum"`);
    }

}
