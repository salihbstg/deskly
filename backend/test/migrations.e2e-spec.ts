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
    // Eski giriş türleri yalnızca son migration geri alınınca vardır.
    await db.undoLastMigration();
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
    // Zincirin sonunda müşteri üyeliği, personel üyeliği bağı, hesaplar, oturumlar ve adres değişikliği,
    // altında ticket liste index'i var.
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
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
    // Eski giriş türleri yalnızca son migration geri alınınca vardır.
    await db.undoLastMigration();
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
    // Önce üyelik bağı, hesap ve oturum migration'ları, sonra adres değişikliği
    // geri alınır.
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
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
    // Son migration eski giriş kayıtlarını siler.
    expect(await rows()).toEqual([]);
    expect(await schemaDiff()).toEqual([]);
  });

  it('hesap migration down/up yalnızca hesap kayıtlarını siler', async () => {
    const db = database.dataSource;
    const [{ id }] = await db.query(
      `INSERT INTO companies(name) VALUES ('h') RETURNING id`,
    );
    // Eski giriş türleri yalnızca son migration geri alınınca vardır.
    await db.undoLastMigration();
    const [{ id: userId }] = await db.query(
      `INSERT INTO users(company_id,full_name,email,role)
       VALUES ($1,'Ada','ada@h.com','FOUNDER') RETURNING id`,
      [id],
    );
    const [{ id: accountId }] = await db.query(
      `INSERT INTO accounts(email,password_hash,email_verified_at)
       VALUES ('ada@h.com','x',now()) RETURNING id`,
    );
    const session = (
      type: string,
      companyId: string | null,
      user: string | null,
      account: string | null,
    ) =>
      db.query(
        `INSERT INTO auth_sessions(subject_type,company_id,user_id,account_id,last_used_at,idle_expires_at,absolute_expires_at)
         VALUES ($1,$2,$3,$4,now(),now(),now())`,
        [type, companyId, user, account],
      );
    await session('STAFF', id, userId, null);
    await session('ACCOUNT', null, null, accountId);
    // Oturum ya bir şirket üyeliğine ya da hesaba aittir.
    await expect(session('ACCOUNT', id, null, accountId)).rejects.toThrow(
      /chk_auth_sessions_subject/,
    );
    await expect(session('STAFF', null, userId, null)).rejects.toThrow(
      /chk_auth_sessions_subject/,
    );
    // Şirketsiz e-posta kaydı yalnızca hesap türlerinde olabilir.
    const notify = (companyId: string | null, type: string) =>
      db.query(
        `INSERT INTO email_notifications(company_id,recipient_email,type) VALUES ($1,'ada@h.com',$2)`,
        [companyId, type],
      );
    await expect(notify(null, 'STAFF_LOGIN')).rejects.toThrow(
      /chk_email_notifications_company/,
    );
    await expect(notify(id, 'PASSWORD_RESET')).rejects.toThrow(
      /chk_email_notifications_company/,
    );
    await notify(null, 'ACCOUNT_SETUP');
    await notify(id, 'STAFF_LOGIN');

    // Önce üyelik bağı, sonra hesaplar.
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    expect(await db.query('SELECT subject_type FROM auth_sessions')).toEqual([
      { subject_type: 'STAFF' },
    ]);
    expect(
      await db.query(
        `SELECT type FROM email_notifications WHERE recipient_email='ada@h.com'`,
      ),
    ).toEqual([{ type: 'STAFF_LOGIN' }]);
    expect(
      await db.query('SELECT 1 FROM users WHERE id=$1', [userId]),
    ).toHaveLength(1);
    await db.runMigrations();
    expect(await db.query('SELECT 1 FROM accounts')).toHaveLength(0);
    expect(await schemaDiff()).toEqual([]);
  });

  it('üyelik bağı migration down/up üyeliği korur, bağı kaldırır', async () => {
    const db = database.dataSource;
    const [{ id }] = await db.query(
      `INSERT INTO companies(name) VALUES ('m') RETURNING id`,
    );
    const [{ id: accountId }] = await db.query(
      `INSERT INTO accounts(email,password_hash,email_verified_at)
       VALUES ('m@h.com','x',now()) RETURNING id`,
    );
    const link = (email: string, account: string) =>
      db.query(
        `INSERT INTO users(company_id,full_name,email,role,account_id)
         VALUES ($1,'M',$2,'FOUNDER',$3)`,
        [id, email, account],
      );
    await link('m@h.com', accountId);
    // Bir hesabın bir şirkette tek üyeliği olur.
    await expect(link('m2@h.com', accountId)).rejects.toThrow(
      /uq_users_company_account/,
    );
    await expect(
      db.query('DELETE FROM accounts WHERE id=$1', [accountId]),
    ).rejects.toThrow(/foreign key/);

    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    expect(
      await db.query('SELECT * FROM users WHERE company_id=$1', [id]),
    ).toEqual([expect.not.objectContaining({ account_id: expect.anything() })]);
    await db.runMigrations();
    expect(
      await db.query('SELECT account_id FROM users WHERE company_id=$1', [id]),
    ).toEqual([{ account_id: null }]);
    expect(await schemaDiff()).toEqual([]);
  });

  it('müşteri üyeliği migration down/up veriyi korur, bağı kaldırır', async () => {
    const db = database.dataSource;
    const [{ id }] = await db.query(
      `INSERT INTO companies(name) VALUES ('c4') RETURNING id`,
    );
    const [{ id: accountId }] = await db.query(
      `INSERT INTO accounts(email,password_hash,email_verified_at)
       VALUES ('c4@h.com','x',now()) RETURNING id`,
    );
    await db.query(
      `INSERT INTO customers(company_id,full_name,email,account_id)
       VALUES ($1,'C','c4@h.com',$2)`,
      [id, accountId],
    );
    // Bağlı üyeliğin adresi hesaptan sapamaz; denetim commit anındadır.
    await expect(
      db.query(`UPDATE customers SET email='x@h.com' WHERE company_id=$1`, [
        id,
      ]),
    ).rejects.toThrow(/FK_48865c51cc2cd4796738f44e3ff/);
    await db.query(
      `INSERT INTO email_verifications(email,purpose,token_hash,expires_at,account_id)
       VALUES ('n@h.com','ACCOUNT_EMAIL_CHANGE','h4',now() + interval '1 hour',$1)`,
      [accountId],
    );

    await db.undoLastMigration();
    await db.undoLastMigration();
    await db.undoLastMigration();
    expect(
      await db.query('SELECT * FROM customers WHERE company_id=$1', [id]),
    ).toEqual([expect.not.objectContaining({ account_id: expect.anything() })]);
    expect(
      await db.query(`SELECT 1 FROM email_verifications WHERE token_hash='h4'`),
    ).toEqual([]);
    await db.runMigrations();
    expect(
      await db.query('SELECT account_id FROM customers WHERE company_id=$1', [
        id,
      ]),
    ).toEqual([{ account_id: null }]);
    expect(await schemaDiff()).toEqual([]);
  });

  it('eski giriş kaldırılırken yalnızca eski kayıtlar silinir', async () => {
    const db = database.dataSource;
    await db.undoLastMigration();
    const [{ id }] = await db.query(
      `INSERT INTO companies(name) VALUES ('l') RETURNING id`,
    );
    const [{ id: userId }] = await db.query(
      `INSERT INTO users(company_id,full_name,email,role)
       VALUES ($1,'L','l@h.com','FOUNDER') RETURNING id`,
      [id],
    );
    const [{ id: accountId }] = await db.query(
      `INSERT INTO accounts(email,password_hash,email_verified_at)
       VALUES ('l@h.com','x',now()) RETURNING id`,
    );
    await db.query(
      `INSERT INTO auth_sessions(subject_type,company_id,user_id,account_id,last_used_at,idle_expires_at,absolute_expires_at)
       VALUES ('STAFF',$1,$2,NULL,now(),now(),now()), ('ACCOUNT',NULL,NULL,$3,now(),now(),now())`,
      [id, userId, accountId],
    );
    await db.query(
      `INSERT INTO email_notifications(company_id,recipient_email,type)
       VALUES ($1,'l@h.com','STAFF_LOGIN'), ($1,'l@h.com','EMAIL_CHANGE')`,
      [id],
    );
    await db.runMigrations();
    expect(
      await db.query(
        `SELECT subject_type::text AS kind FROM auth_sessions WHERE account_id=$2 OR company_id=$1
         UNION ALL SELECT type::text FROM email_notifications WHERE company_id=$1`,
        [id, accountId],
      ),
    ).toEqual([{ kind: 'ACCOUNT' }, { kind: 'EMAIL_CHANGE' }]);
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
