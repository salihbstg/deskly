import { MigrationInterface, QueryRunner } from 'typeorm';

/** Sunucu taraflı oturumlar ve refresh token zinciri. Yalnızca ekleme yapar. */
export class AddAuthSessions1797200000000 implements MigrationInterface {
  name = 'AddAuthSessions1797200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."session_subject_enum" AS ENUM('STAFF', 'CUSTOMER', 'GUEST')`,
    );
    await queryRunner.query(
      `CREATE TABLE "auth_sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "subject_type" "public"."session_subject_enum" NOT NULL, "user_id" uuid, "customer_id" uuid, "ticket_id" uuid, "subject_version" integer NOT NULL DEFAULT '0', "user_agent" character varying(255), "last_used_at" TIMESTAMP WITH TIME ZONE NOT NULL, "idle_expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "absolute_expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "revoked_at" TIMESTAMP WITH TIME ZONE, "revoke_reason" character varying(20), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_auth_sessions_subject" CHECK (("subject_type" = 'STAFF') = ("user_id" IS NOT NULL) AND ("subject_type" = 'CUSTOMER') = ("customer_id" IS NOT NULL) AND ("subject_type" = 'GUEST') = ("ticket_id" IS NOT NULL)), CONSTRAINT "PK_641507381f32580e8479efc36cd" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_auth_sessions_ticket" ON "auth_sessions" ("company_id", "ticket_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_auth_sessions_customer" ON "auth_sessions" ("company_id", "customer_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_auth_sessions_user" ON "auth_sessions" ("company_id", "user_id")`,
    );
    await queryRunner.query(
      `CREATE TABLE "refresh_tokens" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "session_id" uuid NOT NULL, "token_hash" character varying(64) NOT NULL, "used_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_refresh_tokens_token_hash" UNIQUE ("token_hash"), CONSTRAINT "PK_7d8bee0204106019488c4c50ffa" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_refresh_tokens_session" ON "refresh_tokens" ("session_id")`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD CONSTRAINT "FK_14a0399a67c29bfa41005dc002e" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD CONSTRAINT "FK_407f3bc829e4780a72240c64c18" FOREIGN KEY ("company_id", "ticket_id") REFERENCES "tickets"("company_id","id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD CONSTRAINT "FK_25cdb074b7e3684845cb6457dbb" FOREIGN KEY ("company_id", "customer_id") REFERENCES "customers"("company_id","id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "auth_sessions" ADD CONSTRAINT "FK_bae9eb2d500256fcbae80bd185c" FOREIGN KEY ("company_id", "user_id") REFERENCES "users"("company_id","id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "refresh_tokens" ADD CONSTRAINT "FK_3bf308fa93da3966f9e76fcfba4" FOREIGN KEY ("session_id") REFERENCES "auth_sessions"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  /** Tüm oturumlar silinir; kullanıcılar yeniden giriş yapar. */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "refresh_tokens"`);
    await queryRunner.query(`DROP TABLE "auth_sessions"`);
    await queryRunner.query(`DROP TYPE "public"."session_subject_enum"`);
  }
}
