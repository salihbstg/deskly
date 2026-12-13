import { createTestDatabase } from './utils/test-database.js';

describe('Migration zinciri (PostgreSQL)', () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;

  beforeAll(async () => {
    database = await createTestDatabase(true);
  }, 60_000);

  afterAll(async () => {
    await database.drop();
  });

  const schemaDiff = async () =>
    (
      await database.dataSource.driver.createSchemaBuilder().log()
    ).upQueries.map((q) => q.query);

  it('entity ile şema arasında fark yoktur', async () => {
    expect(await schemaDiff()).toEqual([]);
  });

  it('giriş migration down/up çalışır ve giriş kayıtlarını temizler', async () => {
    const db = database.dataSource;
    const [{ id }] = await db.query(
      `INSERT INTO companies(name) VALUES ('a') RETURNING id`,
    );
    await db.query(
      `INSERT INTO email_notifications(company_id,recipient_email,type) VALUES ($1,'a@b.com','STAFF_LOGIN')`,
      [id],
    );
    const storageKeyUnique = () =>
      db.query(
        `SELECT 1 FROM pg_constraint WHERE conname='uq_ticket_attachments_storage_key'`,
      );
    expect(await storageKeyUnique()).toHaveLength(1);
    const listIndex = () =>
      db.query(
        `SELECT 1 FROM pg_indexes WHERE indexname='idx_tickets_company_created'`,
      );
    expect(await listIndex()).toHaveLength(1);
    // Zincirin sonunda adres değişikliği, altında ticket liste index'i var.
    await db.undoLastMigration();
    await db.undoLastMigration();
    expect(await listIndex()).toHaveLength(0);
    await db.undoLastMigration();
    const [{ types }] = await db.query(
      'SELECT enum_range(NULL::notification_type_enum)::text AS types',
    );
    expect(types).toContain('TICKET_ASSIGNED');
    expect(types).not.toContain('TICKET_UNASSIGNED');
    await db.undoLastMigration();
    expect(await storageKeyUnique()).toHaveLength(0);
    await db.undoLastMigration();
    expect(await db.query('SELECT 1 FROM email_notifications')).toHaveLength(0);
    await expect(
      db.query(
        `INSERT INTO email_notifications(company_id,recipient_email,type) VALUES ($1,'a@b.com','STAFF_LOGIN')`,
        [id],
      ),
    ).rejects.toThrow(/enum/);
    await db.runMigrations();
    expect(await listIndex()).toHaveLength(1);
    expect(await schemaDiff()).toEqual([]);
  });

  it('adres değişikliği migration down/up veriyi korur, kendi kayıtlarını siler', async () => {
    const db = database.dataSource;
    const [{ id }] = await db.query(
      `INSERT INTO companies(name) VALUES ('e') RETURNING id`,
    );
    await db.query(
      `INSERT INTO email_notifications(company_id,recipient_email,type)
       VALUES ($1,'a@b.com','EMAIL_CHANGE'), ($1,'a@b.com','CUSTOMER_LOGIN')`,
      [id],
    );
    await db.query(
      `INSERT INTO email_verifications(company_id,email,purpose,token_hash,expires_at)
       VALUES ($1,'a@b.com','EMAIL_CHANGE','h1',now() + interval '1 day'),
              ($1,'a@b.com','CUSTOMER_LOGIN','h2',now() + interval '1 day')`,
      [id],
    );
    await db.undoLastMigration();
    const rows = () =>
      db.query(
        `SELECT type::text AS kind FROM email_notifications WHERE company_id=$1
         UNION ALL SELECT purpose::text FROM email_verifications WHERE company_id=$1`,
        [id],
      );
    expect(await rows()).toEqual([
      { kind: 'CUSTOMER_LOGIN' },
      { kind: 'CUSTOMER_LOGIN' },
    ]);
    await db.runMigrations();
    expect(await rows()).toHaveLength(2);
    expect(await schemaDiff()).toEqual([]);
  });

  it('tüm zincir up -> down -> up çalışır ve kalıntı bırakmaz', async () => {
    const db = database.dataSource;
    const count = db.migrations.length;
    for (let i = 0; i < count; i++) await db.undoLastMigration();
    const leftovers = await db.query(`
      SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> 'migrations'
      UNION ALL SELECT typname FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE nspname='public' AND typtype='e'
      UNION ALL SELECT proname FROM pg_proc WHERE proname LIKE 'fn\\_%'`);
    expect(leftovers).toEqual([]);
    expect(await db.runMigrations()).toHaveLength(count);
    expect(await schemaDiff()).toEqual([]);
  }, 60_000);
});
