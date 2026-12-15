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
  const sign = async (payload: object) => {
    const jwt = context.app.get(JwtService, { strict: false });
    return { Authorization: `Bearer ${await jwt.signAsync(payload)}` };
  };
  const bearer = async (
    sub: string,
    companyId: string,
    type: 'staff' | 'customer' = 'staff',
  ) => {
    const jwt = context.app.get(JwtService, { strict: false });
    const token = await jwt.signAsync({ sub, companyId, type });
    return { Authorization: `Bearer ${token}` };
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
    const sid = await insert(
      `INSERT INTO auth_sessions(subject_type,account_id,last_used_at,idle_expires_at,absolute_expires_at)
       VALUES ('ACCOUNT',$1,now(),now() + interval '1 day',now() + interval '1 day')`,
      [id],
    );
    return { id, email, auth: await sign({ sub: id, type: 'account', sid }) };
  };
  return { sql, sign, bearer, user, company, ticket, account };
}
