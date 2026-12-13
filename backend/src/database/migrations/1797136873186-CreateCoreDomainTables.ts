import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCoreDomainTables1797136873186 implements MigrationInterface {
  name = 'CreateCoreDomainTables1797136873186';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "categories" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "name" character varying(100) NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_categories_company_id" UNIQUE ("company_id", "id"), CONSTRAINT "PK_24dbc6126a28ff948da33e97d3b" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE TYPE "public"."user_role_enum" AS ENUM('FOUNDER', 'EMPLOYEE')`);
    await queryRunner.query(`CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "email" character varying(254) NOT NULL, "full_name" character varying(150) NOT NULL, "role" "public"."user_role_enum" NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "last_assigned_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_users_company_email" UNIQUE ("company_id", "email"), CONSTRAINT "uq_users_company_id" UNIQUE ("company_id", "id"), CONSTRAINT "chk_users_email" CHECK ("email" = lower(btrim("email"))), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_users_assignment_queue" ON "users"  ("company_id", "last_assigned_at") WHERE "role" = 'EMPLOYEE' AND "is_active" = true`);
    await queryRunner.query(`CREATE TABLE "customers" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "email" character varying(254) NOT NULL, "full_name" character varying(150) NOT NULL, "is_active" boolean NOT NULL DEFAULT true, "email_verified_at" TIMESTAMP WITH TIME ZONE, "approved_at" TIMESTAMP WITH TIME ZONE, "approved_by_id" uuid, "external_id" character varying(255), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_customers_company_external_id" UNIQUE ("company_id", "external_id"), CONSTRAINT "uq_customers_company_email" UNIQUE ("company_id", "email"), CONSTRAINT "uq_customers_company_id" UNIQUE ("company_id", "id"), CONSTRAINT "chk_customers_external_id" CHECK ("external_id" IS NULL OR btrim("external_id") <> ''), CONSTRAINT "chk_customers_approval" CHECK (("approved_at" IS NULL) = ("approved_by_id" IS NULL)), CONSTRAINT "chk_customers_email" CHECK ("email" = lower(btrim("email"))), CONSTRAINT "PK_133ec679a801fab5e070f73d3ea" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_customers_approved_by" ON "customers"  ("company_id", "approved_by_id") `);
    await queryRunner.query(`CREATE TYPE "public"."ticket_status_enum" AS ENUM('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')`);
    await queryRunner.query(`CREATE TABLE "tickets" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "category_id" uuid NOT NULL, "customer_id" uuid, "assignee_id" uuid, "requester_email" character varying(254) NOT NULL, "subject" character varying(200) NOT NULL, "status" "public"."ticket_status_enum" NOT NULL DEFAULT 'OPEN', "resolved_at" TIMESTAMP WITH TIME ZONE, "auto_close_at" TIMESTAMP WITH TIME ZONE, "closed_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_tickets_company_id" UNIQUE ("company_id", "id"), CONSTRAINT "chk_tickets_closed_at" CHECK (("status" = 'CLOSED') = ("closed_at" IS NOT NULL)), CONSTRAINT "chk_tickets_resolved_at" CHECK (("status" <> 'RESOLVED' OR "resolved_at" IS NOT NULL) AND ("status" NOT IN ('OPEN', 'IN_PROGRESS') OR "resolved_at" IS NULL)), CONSTRAINT "chk_tickets_auto_close_at" CHECK (("status" = 'RESOLVED') = ("auto_close_at" IS NOT NULL)), CONSTRAINT "chk_tickets_requester_email" CHECK ("requester_email" = lower(btrim("requester_email"))), CONSTRAINT "PK_343bc942ae261cf7a1377f48fd0" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_tickets_auto_close" ON "tickets"  ("auto_close_at") WHERE "status" = 'RESOLVED'`);
    await queryRunner.query(`CREATE INDEX "idx_tickets_unassigned" ON "tickets"  ("company_id", "created_at") WHERE "assignee_id" IS NULL AND "status" <> 'CLOSED'`);
    await queryRunner.query(`CREATE INDEX "idx_tickets_customer" ON "tickets"  ("company_id", "customer_id") `);
    await queryRunner.query(`CREATE INDEX "idx_tickets_category" ON "tickets"  ("company_id", "category_id") `);
    await queryRunner.query(`CREATE INDEX "idx_tickets_assignee" ON "tickets"  ("company_id", "assignee_id", "status") `);
    await queryRunner.query(`CREATE INDEX "idx_tickets_list" ON "tickets"  ("company_id", "status", "created_at") `);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_tickets_active_customer" ON "tickets"  ("company_id", "customer_id") WHERE "status" <> 'CLOSED' AND "customer_id" IS NOT NULL`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_tickets_active_requester" ON "tickets"  ("company_id", "requester_email") WHERE "status" <> 'CLOSED'`);
    await queryRunner.query(`CREATE TYPE "public"."notification_type_enum" AS ENUM('TICKET_VERIFICATION', 'REGISTRATION_VERIFICATION', 'TICKET_ACCESS_LINK', 'TICKET_CREATED', 'TICKET_ASSIGNED', 'NEW_MESSAGE', 'STATUS_CHANGED')`);
    await queryRunner.query(`CREATE TYPE "public"."notification_status_enum" AS ENUM('PENDING', 'SENT', 'FAILED')`);
    await queryRunner.query(`CREATE TABLE "email_notifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "ticket_id" uuid, "recipient_email" character varying(254) NOT NULL, "type" "public"."notification_type_enum" NOT NULL, "status" "public"."notification_status_enum" NOT NULL DEFAULT 'PENDING', "attempts" integer NOT NULL DEFAULT '0', "next_attempt_at" TIMESTAMP WITH TIME ZONE, "last_error" text, "sent_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_email_notifications_recipient" CHECK ("recipient_email" = lower(btrim("recipient_email"))), CONSTRAINT "chk_email_notifications_attempts" CHECK ("attempts" >= 0), CONSTRAINT "chk_email_notifications_sent_at" CHECK (("status" = 'SENT') = ("sent_at" IS NOT NULL)), CONSTRAINT "chk_email_notifications_ticket" CHECK (("type" IN ('TICKET_VERIFICATION', 'REGISTRATION_VERIFICATION') AND "ticket_id" IS NULL) OR ("type" IN ('TICKET_ACCESS_LINK', 'TICKET_CREATED', 'TICKET_ASSIGNED', 'NEW_MESSAGE', 'STATUS_CHANGED') AND "ticket_id" IS NOT NULL)), CONSTRAINT "PK_f4d8ce5003f1ce04365090df2d2" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_email_notifications_ticket" ON "email_notifications"  ("company_id", "ticket_id") `);
    await queryRunner.query(`CREATE INDEX "idx_email_notifications_outbox" ON "email_notifications"  ("next_attempt_at") WHERE "status" = 'PENDING'`);
    await queryRunner.query(`CREATE TYPE "public"."verification_purpose_enum" AS ENUM('TICKET_CREATION', 'TICKET_ACCESS', 'CUSTOMER_REGISTRATION')`);
    await queryRunner.query(`CREATE TABLE "email_verifications" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "ticket_id" uuid, "email" character varying(254) NOT NULL, "purpose" "public"."verification_purpose_enum" NOT NULL, "token_hash" character varying(128) NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "consumed_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_email_verifications_token_hash" UNIQUE ("token_hash"), CONSTRAINT "chk_email_verifications_consumed" CHECK ("consumed_at" IS NULL OR "consumed_at" <= "expires_at"), CONSTRAINT "chk_email_verifications_expiry" CHECK ("expires_at" > "created_at"), CONSTRAINT "chk_email_verifications_ticket" CHECK (("purpose" = 'TICKET_ACCESS') = ("ticket_id" IS NOT NULL)), CONSTRAINT "chk_email_verifications_email" CHECK ("email" = lower(btrim("email"))), CONSTRAINT "PK_c1ea2921e767f83cd44c0af203f" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_email_verifications_expires_at" ON "email_verifications"  ("expires_at") `);
    await queryRunner.query(`CREATE INDEX "idx_email_verifications_ticket" ON "email_verifications"  ("company_id", "ticket_id") `);
    await queryRunner.query(`CREATE INDEX "idx_email_verifications_scope" ON "email_verifications"  ("company_id", "email", "purpose") `);
    await queryRunner.query(`CREATE TYPE "public"."assignment_method_enum" AS ENUM('AUTO', 'MANUAL')`);
    await queryRunner.query(`CREATE TYPE "public"."assignment_reason_enum" AS ENUM('NEW_TICKET', 'ASSIGNEE_DEACTIVATED', 'PENDING_BACKLOG', 'MANUAL')`);
    await queryRunner.query(`CREATE TABLE "ticket_assignment_history" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "ticket_id" uuid NOT NULL, "previous_assignee_id" uuid, "new_assignee_id" uuid, "method" "public"."assignment_method_enum" NOT NULL, "reason" "public"."assignment_reason_enum" NOT NULL, "assigned_by_user_id" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT clock_timestamp(), CONSTRAINT "chk_assignment_history_change" CHECK ("previous_assignee_id" IS DISTINCT FROM "new_assignee_id"), CONSTRAINT "chk_assignment_history_reason" CHECK (("method" = 'MANUAL') = ("reason" = 'MANUAL')), CONSTRAINT "chk_assignment_history_actor" CHECK (("method" = 'AUTO') = ("assigned_by_user_id" IS NULL)), CONSTRAINT "PK_3b762778292316ac1fc69051a43" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_assignment_history_actor" ON "ticket_assignment_history"  ("company_id", "assigned_by_user_id") `);
    await queryRunner.query(`CREATE INDEX "idx_assignment_history_new" ON "ticket_assignment_history"  ("company_id", "new_assignee_id") `);
    await queryRunner.query(`CREATE INDEX "idx_assignment_history_previous" ON "ticket_assignment_history"  ("company_id", "previous_assignee_id") `);
    await queryRunner.query(`CREATE INDEX "idx_assignment_history_ticket" ON "ticket_assignment_history"  ("company_id", "ticket_id", "created_at") `);
    await queryRunner.query(`CREATE TABLE "blocked_emails" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "email" character varying(254) NOT NULL, "blocked_by_id" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_blocked_emails_company_email" UNIQUE ("company_id", "email"), CONSTRAINT "chk_blocked_emails_email" CHECK ("email" = lower(btrim("email"))), CONSTRAINT "PK_59bb05e923ca6ca5915a98c4eaf" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_blocked_emails_blocked_by" ON "blocked_emails"  ("company_id", "blocked_by_id") `);
    await queryRunner.query(`CREATE TYPE "public"."message_sender_type_enum" AS ENUM('CUSTOMER', 'EMPLOYEE')`);
    await queryRunner.query(`CREATE TABLE "ticket_messages" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "ticket_id" uuid NOT NULL, "sender_type" "public"."message_sender_type_enum" NOT NULL, "sender_user_id" uuid, "sender_email" character varying(254), "body" text NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "uq_ticket_messages_company_id" UNIQUE ("company_id", "id"), CONSTRAINT "chk_ticket_messages_sender_email" CHECK ("sender_email" = lower(btrim("sender_email"))), CONSTRAINT "chk_ticket_messages_sender" CHECK (("sender_type" = 'EMPLOYEE' AND "sender_user_id" IS NOT NULL AND "sender_email" IS NULL) OR ("sender_type" = 'CUSTOMER' AND "sender_user_id" IS NULL AND "sender_email" IS NOT NULL)), CONSTRAINT "PK_37beb692dedf7eccb4e519ccec1" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_ticket_messages_sender" ON "ticket_messages"  ("company_id", "sender_user_id") `);
    await queryRunner.query(`CREATE INDEX "idx_ticket_messages_ticket" ON "ticket_messages"  ("company_id", "ticket_id", "created_at") `);
    await queryRunner.query(`CREATE TABLE "ticket_attachments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "message_id" uuid NOT NULL, "file_name" character varying(255) NOT NULL, "mime_type" character varying(50) NOT NULL, "size_bytes" integer NOT NULL, "storage_key" character varying(500) NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "chk_ticket_attachments_size" CHECK ("size_bytes" > 0 AND "size_bytes" <= 20971520), CONSTRAINT "chk_ticket_attachments_mime_type" CHECK ("mime_type" IN ('image/png', 'image/jpeg', 'text/plain', 'application/pdf')), CONSTRAINT "PK_7e5011f87f95e78fe4bd7d982a3" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE INDEX "idx_ticket_attachments_message" ON "ticket_attachments"  ("company_id", "message_id") `);
    await queryRunner.query(`CREATE TYPE "public"."status_change_actor_type_enum" AS ENUM('USER', 'CUSTOMER', 'SYSTEM')`);
    await queryRunner.query(`CREATE TABLE "ticket_status_history" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "company_id" uuid NOT NULL, "ticket_id" uuid NOT NULL, "previous_status" "public"."ticket_status_enum", "new_status" "public"."ticket_status_enum" NOT NULL, "actor_type" "public"."status_change_actor_type_enum" NOT NULL, "changed_by_user_id" uuid, "changed_by_email" character varying(254), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT clock_timestamp(), CONSTRAINT "chk_status_history_email" CHECK ("changed_by_email" = lower(btrim("changed_by_email"))), CONSTRAINT "chk_status_history_transition" CHECK ("previous_status" IS DISTINCT FROM "new_status" AND "previous_status" IS DISTINCT FROM 'CLOSED'), CONSTRAINT "chk_status_history_actor" CHECK (("actor_type" = 'USER' AND "changed_by_user_id" IS NOT NULL AND "changed_by_email" IS NULL) OR ("actor_type" = 'CUSTOMER' AND "changed_by_user_id" IS NULL AND "changed_by_email" IS NOT NULL) OR ("actor_type" = 'SYSTEM' AND "changed_by_user_id" IS NULL AND "changed_by_email" IS NULL)), CONSTRAINT "PK_d989dae9e6078a6d4ce1aca63f7" PRIMARY KEY ("id"))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_status_history_opening" ON "ticket_status_history"  ("company_id", "ticket_id") WHERE "previous_status" IS NULL`);
    await queryRunner.query(`CREATE INDEX "idx_status_history_user" ON "ticket_status_history"  ("company_id", "changed_by_user_id") `);
    await queryRunner.query(`CREATE INDEX "idx_status_history_ticket" ON "ticket_status_history"  ("company_id", "ticket_id", "created_at") `);
    await queryRunner.query(`ALTER TABLE "companies" ADD "auto_close_hours" integer NOT NULL DEFAULT '24'`);
    await queryRunner.query(`ALTER TABLE "companies" ADD CONSTRAINT "chk_companies_auto_close_hours" CHECK ("auto_close_hours" > 0)`);
    await queryRunner.query(`ALTER TABLE "categories" ADD CONSTRAINT "FK_987f987126a3f2e4f9ec03db04e" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "FK_7ae6334059289559722437bcc1c" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "customers" ADD CONSTRAINT "FK_f0e29920aaf871f3eddbea69f0d" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "customers" ADD CONSTRAINT "FK_5a68b61a9258bd2dcb76d65f4bc" FOREIGN KEY ("company_id", "approved_by_id") REFERENCES "users"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "tickets" ADD CONSTRAINT "FK_2ee28ac979e32556a128d2089c0" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "tickets" ADD CONSTRAINT "FK_12145b849ae7f6ace75400752a3" FOREIGN KEY ("company_id", "assignee_id") REFERENCES "users"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "tickets" ADD CONSTRAINT "FK_5d5da6be77da78a70971de999ed" FOREIGN KEY ("company_id", "customer_id") REFERENCES "customers"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "tickets" ADD CONSTRAINT "FK_9f1ca314fadee4fc5b4c7a0748f" FOREIGN KEY ("company_id", "category_id") REFERENCES "categories"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "email_notifications" ADD CONSTRAINT "FK_f547ebf42be783e51483e57e579" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "email_notifications" ADD CONSTRAINT "FK_50be54f6b2b457884c69e59639f" FOREIGN KEY ("company_id", "ticket_id") REFERENCES "tickets"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "email_verifications" ADD CONSTRAINT "FK_82a01d0b675a05ebdb410690ebc" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "email_verifications" ADD CONSTRAINT "FK_d1acb3dacf45af6d96e65424e3f" FOREIGN KEY ("company_id", "ticket_id") REFERENCES "tickets"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" ADD CONSTRAINT "FK_b3e11b566fc0493fd282dfc3f7d" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" ADD CONSTRAINT "FK_28f56fc1c5e0743447149ea242b" FOREIGN KEY ("company_id", "assigned_by_user_id") REFERENCES "users"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" ADD CONSTRAINT "FK_50897e4745023f379e1197ebf1d" FOREIGN KEY ("company_id", "new_assignee_id") REFERENCES "users"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" ADD CONSTRAINT "FK_c607bc60eed1c3fb9871fe35c92" FOREIGN KEY ("company_id", "previous_assignee_id") REFERENCES "users"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" ADD CONSTRAINT "FK_824e481fb0a0ff10da2386537f6" FOREIGN KEY ("company_id", "ticket_id") REFERENCES "tickets"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "blocked_emails" ADD CONSTRAINT "FK_687835403f06a070445a359ddc9" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "blocked_emails" ADD CONSTRAINT "FK_f42e7b8246c5a86750863878ea8" FOREIGN KEY ("company_id", "blocked_by_id") REFERENCES "users"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_messages" ADD CONSTRAINT "FK_f934faed63feb913752be6fd8af" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_messages" ADD CONSTRAINT "FK_ad09c71b2ca072f884f459aeb7a" FOREIGN KEY ("company_id", "sender_user_id") REFERENCES "users"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_messages" ADD CONSTRAINT "FK_fc7ad922b8164a2337a921a0868" FOREIGN KEY ("company_id", "ticket_id") REFERENCES "tickets"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_attachments" ADD CONSTRAINT "FK_5414d9f909909733c8f5b611f5f" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_attachments" ADD CONSTRAINT "FK_77d6b4014d3e3f8ffce139aff32" FOREIGN KEY ("company_id", "message_id") REFERENCES "ticket_messages"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_status_history" ADD CONSTRAINT "FK_84b070b223dfc856b45182df1fe" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_status_history" ADD CONSTRAINT "FK_9acb226fa3683ff9aa6da8b1c70" FOREIGN KEY ("company_id", "changed_by_user_id") REFERENCES "users"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await queryRunner.query(`ALTER TABLE "ticket_status_history" ADD CONSTRAINT "FK_c8effcf37001c81141feb03c39f" FOREIGN KEY ("company_id", "ticket_id") REFERENCES "tickets"("company_id","id") ON DELETE RESTRICT ON UPDATE NO ACTION`);

    // --- Elle yazılan bölüm: ifade index'i ve trigger'lar ---
    await queryRunner.query(`CREATE UNIQUE INDEX "uq_categories_company_name" ON "categories" ("company_id", lower("name"))`);
    await queryRunner.query(`CREATE FUNCTION "fn_tickets_closed_is_final"() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'CLOSED ticket yeniden açılamaz (%)', OLD.id USING ERRCODE = 'check_violation';
    END $$`);
    await queryRunner.query(`CREATE TRIGGER "trg_tickets_closed_is_final" BEFORE UPDATE OF "status" ON "tickets"
    FOR EACH ROW WHEN (OLD.status = 'CLOSED' AND NEW.status <> 'CLOSED')
    EXECUTE FUNCTION "fn_tickets_closed_is_final"()`);
    await queryRunner.query(`CREATE FUNCTION "fn_status_history_chain"() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE last_status "ticket_status_enum";
    BEGIN
      PERFORM 1 FROM "tickets" WHERE company_id = NEW.company_id AND id = NEW.ticket_id FOR NO KEY UPDATE;
      SELECT new_status INTO last_status FROM "ticket_status_history"
        WHERE company_id = NEW.company_id AND ticket_id = NEW.ticket_id
        ORDER BY created_at DESC LIMIT 1;
      IF NEW.previous_status IS DISTINCT FROM last_status
         OR (last_status IS NULL AND NEW.new_status <> 'OPEN') THEN
        RAISE EXCEPTION 'Geçersiz durum geçmişi zinciri (ticket %)', NEW.ticket_id USING ERRCODE = 'check_violation';
      END IF;
      NEW.created_at := clock_timestamp();
      RETURN NEW;
    END $$`);
    await queryRunner.query(`CREATE TRIGGER "trg_status_history_chain" BEFORE INSERT ON "ticket_status_history"
    FOR EACH ROW EXECUTE FUNCTION "fn_status_history_chain"()`);
    await queryRunner.query(`CREATE FUNCTION "fn_status_history_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      RAISE EXCEPTION 'ticket_status_history yalnızca eklemeye açıktır' USING ERRCODE = 'check_violation';
    END $$`);
    await queryRunner.query(`CREATE TRIGGER "trg_status_history_append_only" BEFORE UPDATE OR DELETE ON "ticket_status_history"
    FOR EACH ROW EXECUTE FUNCTION "fn_status_history_append_only"()`);
    await queryRunner.query(`CREATE FUNCTION "fn_assert_ticket_consistency"() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE
      v_company uuid := NEW.company_id;
      v_ticket uuid;
      current_status "ticket_status_enum";
      last_status "ticket_status_enum";
    BEGIN
      IF TG_TABLE_NAME = 'tickets' THEN
        v_ticket := NEW.id;
      ELSE
        v_ticket := NEW.ticket_id;
      END IF;

      SELECT status INTO current_status FROM "tickets" WHERE company_id = v_company AND id = v_ticket;
      IF NOT FOUND THEN
        RETURN NULL;
      END IF;

      SELECT new_status INTO last_status FROM "ticket_status_history"
        WHERE company_id = v_company AND ticket_id = v_ticket
        ORDER BY created_at DESC LIMIT 1;
      IF current_status IS DISTINCT FROM last_status THEN
        RAISE EXCEPTION 'Ticket durumu son geçmiş kaydıyla uyuşmuyor (%)', v_ticket USING ERRCODE = 'check_violation';
      END IF;

      IF TG_TABLE_NAME = 'tickets' AND TG_OP = 'INSERT' AND NOT EXISTS (
        SELECT 1 FROM "ticket_messages" WHERE company_id = v_company AND ticket_id = v_ticket
      ) THEN
        RAISE EXCEPTION 'Ticket ilk mesajı olmadan oluşturulamaz (%)', v_ticket USING ERRCODE = 'check_violation';
      END IF;
      RETURN NULL;
    END $$`);
    await queryRunner.query(`CREATE CONSTRAINT TRIGGER "trg_tickets_consistency" AFTER INSERT OR UPDATE OF "status" ON "tickets"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "fn_assert_ticket_consistency"()`);
    await queryRunner.query(`CREATE CONSTRAINT TRIGGER "trg_status_history_consistency" AFTER INSERT ON "ticket_status_history"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "fn_assert_ticket_consistency"()`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "ticket_status_history" DROP CONSTRAINT "FK_c8effcf37001c81141feb03c39f"`);
    await queryRunner.query(`ALTER TABLE "ticket_status_history" DROP CONSTRAINT "FK_9acb226fa3683ff9aa6da8b1c70"`);
    await queryRunner.query(`ALTER TABLE "ticket_status_history" DROP CONSTRAINT "FK_84b070b223dfc856b45182df1fe"`);
    await queryRunner.query(`ALTER TABLE "ticket_attachments" DROP CONSTRAINT "FK_77d6b4014d3e3f8ffce139aff32"`);
    await queryRunner.query(`ALTER TABLE "ticket_attachments" DROP CONSTRAINT "FK_5414d9f909909733c8f5b611f5f"`);
    await queryRunner.query(`ALTER TABLE "ticket_messages" DROP CONSTRAINT "FK_fc7ad922b8164a2337a921a0868"`);
    await queryRunner.query(`ALTER TABLE "ticket_messages" DROP CONSTRAINT "FK_ad09c71b2ca072f884f459aeb7a"`);
    await queryRunner.query(`ALTER TABLE "ticket_messages" DROP CONSTRAINT "FK_f934faed63feb913752be6fd8af"`);
    await queryRunner.query(`ALTER TABLE "blocked_emails" DROP CONSTRAINT "FK_f42e7b8246c5a86750863878ea8"`);
    await queryRunner.query(`ALTER TABLE "blocked_emails" DROP CONSTRAINT "FK_687835403f06a070445a359ddc9"`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" DROP CONSTRAINT "FK_824e481fb0a0ff10da2386537f6"`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" DROP CONSTRAINT "FK_c607bc60eed1c3fb9871fe35c92"`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" DROP CONSTRAINT "FK_50897e4745023f379e1197ebf1d"`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" DROP CONSTRAINT "FK_28f56fc1c5e0743447149ea242b"`);
    await queryRunner.query(`ALTER TABLE "ticket_assignment_history" DROP CONSTRAINT "FK_b3e11b566fc0493fd282dfc3f7d"`);
    await queryRunner.query(`ALTER TABLE "email_verifications" DROP CONSTRAINT "FK_d1acb3dacf45af6d96e65424e3f"`);
    await queryRunner.query(`ALTER TABLE "email_verifications" DROP CONSTRAINT "FK_82a01d0b675a05ebdb410690ebc"`);
    await queryRunner.query(`ALTER TABLE "email_notifications" DROP CONSTRAINT "FK_50be54f6b2b457884c69e59639f"`);
    await queryRunner.query(`ALTER TABLE "email_notifications" DROP CONSTRAINT "FK_f547ebf42be783e51483e57e579"`);
    await queryRunner.query(`ALTER TABLE "tickets" DROP CONSTRAINT "FK_9f1ca314fadee4fc5b4c7a0748f"`);
    await queryRunner.query(`ALTER TABLE "tickets" DROP CONSTRAINT "FK_5d5da6be77da78a70971de999ed"`);
    await queryRunner.query(`ALTER TABLE "tickets" DROP CONSTRAINT "FK_12145b849ae7f6ace75400752a3"`);
    await queryRunner.query(`ALTER TABLE "tickets" DROP CONSTRAINT "FK_2ee28ac979e32556a128d2089c0"`);
    await queryRunner.query(`ALTER TABLE "customers" DROP CONSTRAINT "FK_5a68b61a9258bd2dcb76d65f4bc"`);
    await queryRunner.query(`ALTER TABLE "customers" DROP CONSTRAINT "FK_f0e29920aaf871f3eddbea69f0d"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_7ae6334059289559722437bcc1c"`);
    await queryRunner.query(`ALTER TABLE "categories" DROP CONSTRAINT "FK_987f987126a3f2e4f9ec03db04e"`);
    await queryRunner.query(`ALTER TABLE "companies" DROP CONSTRAINT "chk_companies_auto_close_hours"`);
    await queryRunner.query(`ALTER TABLE "companies" DROP COLUMN "auto_close_hours"`);
    await queryRunner.query(`DROP INDEX "public"."idx_status_history_ticket"`);
    await queryRunner.query(`DROP INDEX "public"."idx_status_history_user"`);
    await queryRunner.query(`DROP INDEX "public"."uq_status_history_opening"`);
    await queryRunner.query(`DROP TABLE "ticket_status_history"`);
    await queryRunner.query(`DROP TYPE "public"."status_change_actor_type_enum"`);
    await queryRunner.query(`DROP INDEX "public"."idx_ticket_attachments_message"`);
    await queryRunner.query(`DROP TABLE "ticket_attachments"`);
    await queryRunner.query(`DROP INDEX "public"."idx_ticket_messages_ticket"`);
    await queryRunner.query(`DROP INDEX "public"."idx_ticket_messages_sender"`);
    await queryRunner.query(`DROP TABLE "ticket_messages"`);
    await queryRunner.query(`DROP TYPE "public"."message_sender_type_enum"`);
    await queryRunner.query(`DROP INDEX "public"."idx_blocked_emails_blocked_by"`);
    await queryRunner.query(`DROP TABLE "blocked_emails"`);
    await queryRunner.query(`DROP INDEX "public"."idx_assignment_history_ticket"`);
    await queryRunner.query(`DROP INDEX "public"."idx_assignment_history_previous"`);
    await queryRunner.query(`DROP INDEX "public"."idx_assignment_history_new"`);
    await queryRunner.query(`DROP INDEX "public"."idx_assignment_history_actor"`);
    await queryRunner.query(`DROP TABLE "ticket_assignment_history"`);
    await queryRunner.query(`DROP TYPE "public"."assignment_reason_enum"`);
    await queryRunner.query(`DROP TYPE "public"."assignment_method_enum"`);
    await queryRunner.query(`DROP INDEX "public"."idx_email_verifications_scope"`);
    await queryRunner.query(`DROP INDEX "public"."idx_email_verifications_ticket"`);
    await queryRunner.query(`DROP INDEX "public"."idx_email_verifications_expires_at"`);
    await queryRunner.query(`DROP TABLE "email_verifications"`);
    await queryRunner.query(`DROP TYPE "public"."verification_purpose_enum"`);
    await queryRunner.query(`DROP INDEX "public"."idx_email_notifications_outbox"`);
    await queryRunner.query(`DROP INDEX "public"."idx_email_notifications_ticket"`);
    await queryRunner.query(`DROP TABLE "email_notifications"`);
    await queryRunner.query(`DROP TYPE "public"."notification_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."notification_type_enum"`);
    await queryRunner.query(`DROP INDEX "public"."uq_tickets_active_requester"`);
    await queryRunner.query(`DROP INDEX "public"."uq_tickets_active_customer"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_list"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_assignee"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_category"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_customer"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_unassigned"`);
    await queryRunner.query(`DROP INDEX "public"."idx_tickets_auto_close"`);
    await queryRunner.query(`DROP TABLE "tickets"`);
    await queryRunner.query(`DROP TYPE "public"."ticket_status_enum"`);
    await queryRunner.query(`DROP INDEX "public"."idx_customers_approved_by"`);
    await queryRunner.query(`DROP TABLE "customers"`);
    await queryRunner.query(`DROP INDEX "public"."idx_users_assignment_queue"`);
    await queryRunner.query(`DROP TABLE "users"`);
    await queryRunner.query(`DROP TYPE "public"."user_role_enum"`);
    await queryRunner.query(`DROP TABLE "categories"`);
    await queryRunner.query(`DROP FUNCTION "fn_assert_ticket_consistency"()`);
    await queryRunner.query(`DROP FUNCTION "fn_status_history_append_only"()`);
    await queryRunner.query(`DROP FUNCTION "fn_status_history_chain"()`);
    await queryRunner.query(`DROP FUNCTION "fn_tickets_closed_is_final"()`);
  }
}
