import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import { createTestApp } from './test-app.js';

type Context = Awaited<ReturnType<typeof createTestApp>>;

/** E2E verisi: kimlikler gerçek JwtService ile imzalanır. */
export function seeder(context: Context) {
  let sequence = 0;
  const sql = (query: string, params: unknown[] = []) =>
    context.db.query(query, params);
  const insert = async (query: string, params: unknown[]) =>
    (await sql(`${query} RETURNING id`, params))[0].id as string;
  /** Misafir içeriğinde `sid` anahtarı yoksa o talep için oturum açılır. */
  const sign = async (payload: object) => {
    const claims = payload as Record<string, unknown>;
    if (claims.type === 'guest' && !('sid' in claims)) {
      const [session] = await sql(
        `INSERT INTO auth_sessions(company_id,subject_type,ticket_id,last_used_at,idle_expires_at,absolute_expires_at)
         SELECT company_id,'GUEST',id,now(),now() + interval '1 day',now() + interval '1 day'
         FROM tickets WHERE id=$1 AND company_id=$2 RETURNING id`,
        [claims.ticketId, claims.companyId],
      );
      if (session) payload = { ...claims, sid: session.id };
    }
    const jwt = context.app.get(JwtService, { strict: false });
    return { Authorization: `Bearer ${await jwt.signAsync(payload)}` };
  };
  const session = (accountId: string) =>
    insert(
      `INSERT INTO auth_sessions(subject_type,account_id,last_used_at,idle_expires_at,absolute_expires_at)
       VALUES ('ACCOUNT',$1,now(),now() + interval '1 day',now() + interval '1 day')`,
      [accountId],
    );
  /** Üyeliği bir hesaba bağlar ve o hesabın oturumuyla token imzalar. */
  const bearer = async (
    sub: string,
    companyId: string,
    type: 'staff' | 'customer' = 'staff',
  ) => sign(await payload(sub, companyId, type));
  const payload = async (
    sub: string,
    companyId: string,
    type: 'staff' | 'customer' = 'staff',
  ) => {
    const table = type === 'staff' ? 'users' : 'customers';
    const [member] = await sql(
      `SELECT email, account_id FROM ${table} WHERE id=$1 AND company_id=$2`,
      [sub, companyId],
    );
    let sid: string = randomUUID();
    if (member) {
      let accountId = member.account_id as string | null;
      if (!accountId) {
        await sql(
          `INSERT INTO accounts(email,password_hash,email_verified_at)
           VALUES ($1,'x',now()) ON CONFLICT (email) DO NOTHING`,
          [member.email],
        );
        const [found] = await sql('SELECT id FROM accounts WHERE email=$1', [
          member.email,
        ]);
        accountId = found.id as string;
        await sql(`UPDATE ${table} SET account_id=$1 WHERE id=$2`, [
          accountId,
          sub,
        ]);
      }
      sid = await session(accountId);
    }
    const [version] =
      type === 'customer'
        ? await sql('SELECT session_version v FROM customers WHERE id=$1', [
            sub,
          ])
        : [];
    return { sub, companyId, type, sid, ...(version && { ver: version.v }) };
  };
  const user = (companyId: string, role = 'EMPLOYEE', email?: string) =>
    insert(
      `INSERT INTO users(company_id,email,full_name,role) VALUES ($1,$2,'U',$3)`,
      [companyId, email ?? `u${++sequence}@x.com`, role],
    );
  const company = async () => {
    const id = await insert(`INSERT INTO companies(name) VALUES ($1)`, ['c']);
    const founderId = await user(id, 'FOUNDER');
    return { id, founderId, auth: await bearer(founderId, id) };
  };
  /** Trigger kuralları gereği ticket, ilk mesaj ve geçmiş birlikte yazılır. */
  const ticket = async (
    companyId: string,
    assigneeId: string | null,
    { id: fixedId, createdAt }: { id?: string; createdAt?: string } = {},
  ) => {
    const email = `t${++sequence}@x.com`;
    return context.db.transaction(async (m) => {
      const [category] = await m.query(
        `INSERT INTO categories(company_id,name) VALUES ($1,$2) RETURNING id`,
        [companyId, email],
      );
      const [{ id }] = await m.query(
        `INSERT INTO tickets(id,company_id,category_id,assignee_id,requester_email,subject,created_at)
         VALUES (COALESCE($5::uuid, uuid_generate_v4()),$1,$2,$3,$4,'s',
                 COALESCE($6::timestamptz, now())) RETURNING id`,
        [companyId, category.id, assigneeId, email, fixedId, createdAt],
      );
      await m.query(
        `INSERT INTO ticket_messages(company_id,ticket_id,sender_type,sender_email,body)
         VALUES ($1,$2,'CUSTOMER',$3,'x')`,
        [companyId, id, email],
      );
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,new_status,actor_type,changed_by_email)
         VALUES ($1,$2,'OPEN','CUSTOMER',$3)`,
        [companyId, id, email],
      );
      return { id: id as string, email };
    });
  };
  /** Doğrulanmış hesap ve açık hesap oturumu. */
  const account = async (email = `a${randomUUID()}@x.com`) => {
    const id = await insert(
      `INSERT INTO accounts(email,password_hash,email_verified_at)
       VALUES ($1,'x',now())`,
      [email],
    );
    const sid = await session(id);
    return { id, email, auth: await sign({ sub: id, type: 'account', sid }) };
  };
  /** Hesaba bağlı müşterinin adresi hesabıyla birlikte değişir (FK). */
  const rename = (customerId: string, email: string) =>
    sql(
      `WITH linked AS (UPDATE accounts SET email=$2 WHERE id=(SELECT account_id FROM customers WHERE id=$1))
       UPDATE customers SET email=$2 WHERE id=$1`,
      [customerId, email],
    );
  return {
    rename,
    sql,
    sign,
    bearer,
    payload,
    session,
    user,
    company,
    ticket,
    account,
  };
}
