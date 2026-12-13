import { MigrationInterface, QueryRunner } from 'typeorm';

export class EnforceTicketStatusTransitions1797140000000
  implements MigrationInterface
{
  name = 'EnforceTicketStatusTransitions1797140000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1) İzinli geçiş + aktör türü. IS NOT NULL ayrımı, NULL sonucunun
    //    CHECK'ten geçmesini önler.
    await queryRunner.query(`ALTER TABLE "ticket_status_history" ADD CONSTRAINT "chk_status_history_allowed_transition" CHECK (
      ("previous_status" IS NULL AND "new_status" = 'OPEN' AND "actor_type" = 'CUSTOMER')
      OR ("previous_status" IS NOT NULL AND (
        ("previous_status" = 'OPEN' AND "new_status" IN ('IN_PROGRESS', 'RESOLVED', 'CLOSED') AND "actor_type" = 'USER')
        OR ("previous_status" = 'IN_PROGRESS' AND "new_status" IN ('RESOLVED', 'CLOSED') AND "actor_type" = 'USER')
        OR ("previous_status" = 'RESOLVED' AND "new_status" = 'OPEN' AND "actor_type" = 'CUSTOMER')
        OR ("previous_status" = 'RESOLVED' AND "new_status" = 'CLOSED' AND "actor_type" = 'SYSTEM')
      ))
    )`);

    // 2) Aktörün kaynağı: çalışan aktif bir EMPLOYEE, müşteri ticket sahibi olmalı.
    await queryRunner.query(`CREATE FUNCTION "fn_status_history_source"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.actor_type = 'USER' AND NOT EXISTS (
          SELECT 1 FROM "users"
          WHERE company_id = NEW.company_id AND id = NEW.changed_by_user_id
            AND role = 'EMPLOYEE' AND is_active
        ) THEN
          RAISE EXCEPTION 'Durumu yalnızca aktif bir Employee değiştirebilir (ticket %)', NEW.ticket_id USING ERRCODE = 'check_violation';
        END IF;

        IF NEW.actor_type = 'CUSTOMER' AND NOT EXISTS (
          SELECT 1 FROM "tickets" t
          LEFT JOIN "customers" c ON c.company_id = t.company_id AND c.id = t.customer_id
          WHERE t.company_id = NEW.company_id AND t.id = NEW.ticket_id
            AND NEW.changed_by_email IN (t.requester_email, c.email)
        ) THEN
          RAISE EXCEPTION 'Müşteri aktörü ticket sahibi değil (ticket %)', NEW.ticket_id USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END $$`);
    await queryRunner.query(`CREATE TRIGGER "trg_status_history_source" BEFORE INSERT ON "ticket_status_history"
      FOR EACH ROW EXECUTE FUNCTION "fn_status_history_source"()`);

    // 3) RESOLVED -> OPEN yalnızca aynı transaction'da yazılmış müşteri yanıtıyla.
    //    created_at varsayılanı now() = transaction başlangıcıdır.
    await queryRunner.query(`CREATE FUNCTION "fn_assert_reopen_has_reply"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM "ticket_messages"
          WHERE company_id = NEW.company_id AND ticket_id = NEW.ticket_id
            AND sender_type = 'CUSTOMER' AND sender_email = NEW.changed_by_email
            AND created_at = now()
        ) THEN
          RAISE EXCEPTION 'RESOLVED ticket yalnızca müşteri yanıtıyla açılır (ticket %)', NEW.ticket_id USING ERRCODE = 'check_violation';
        END IF;
        RETURN NULL;
      END $$`);
    await queryRunner.query(`CREATE CONSTRAINT TRIGGER "trg_status_history_reopen_reply" AFTER INSERT ON "ticket_status_history"
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
      WHEN (NEW.previous_status = 'RESOLVED' AND NEW.new_status = 'OPEN')
      EXECUTE FUNCTION "fn_assert_reopen_has_reply"()`);

    // 4) RESOLVED -> CLOSED yalnızca otomatik kapanma süresi dolunca.
    await queryRunner.query(`CREATE FUNCTION "fn_tickets_auto_close_due"() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF OLD.auto_close_at > clock_timestamp() THEN
          RAISE EXCEPTION 'Otomatik kapanma süresi dolmadı (ticket %)', OLD.id USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
      END $$`);
    await queryRunner.query(`CREATE TRIGGER "trg_tickets_auto_close_due" BEFORE UPDATE OF "status" ON "tickets"
      FOR EACH ROW WHEN (OLD.status = 'RESOLVED' AND NEW.status = 'CLOSED')
      EXECUTE FUNCTION "fn_tickets_auto_close_due"()`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TRIGGER "trg_tickets_auto_close_due" ON "tickets"`);
    await queryRunner.query(`DROP FUNCTION "fn_tickets_auto_close_due"()`);
    await queryRunner.query(`DROP TRIGGER "trg_status_history_reopen_reply" ON "ticket_status_history"`);
    await queryRunner.query(`DROP FUNCTION "fn_assert_reopen_has_reply"()`);
    await queryRunner.query(`DROP TRIGGER "trg_status_history_source" ON "ticket_status_history"`);
    await queryRunner.query(`DROP FUNCTION "fn_status_history_source"()`);
    await queryRunner.query(`ALTER TABLE "ticket_status_history" DROP CONSTRAINT "chk_status_history_allowed_transition"`);
  }
}
