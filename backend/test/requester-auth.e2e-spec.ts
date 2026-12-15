import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { RateLimitService } from '../src/common/rate-limit.js';
import {
  MAIL_TRANSPORT,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { Requesters } from '../src/security/decorators/auth.decorators.js';
import { RequesterTicketGuard } from '../src/security/guards/requester-ticket.guard.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

/** Henüz ticket endpoint'i yok: gerçek guard'ları taşıyan deneme route'u. */
@Controller('probe/tickets')
class ProbeController {
  @Get(':ticketId')
  @Requesters()
  @UseGuards(RequesterTicketGuard)
  read() {
    return { ok: true };
  }
}

describe('Customer ve Guest kimlik doğrulama (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let transport: TestTransport;
  let worker: OutboxWorker;

  beforeAll(async () => {
    context = await createTestApp([ProbeController]);
    seed = seeder(context);
    transport = context.app.get(MAIL_TRANSPORT, { strict: false });
    worker = context.app.get(OutboxWorker, { strict: false });
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    context.app.get(RateLimitService, { strict: false })['windows'].clear();
    transport.sent.length = 0;
    await seed.sql('DELETE FROM email_notifications');
  });

  const http = () => request(context.app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const notifications = () => seed.sql('SELECT * FROM email_notifications');

  /** İsteği yapar, yanıttan sonra yazılan outbox kaydını gönderir. */
  const requestMail = async (
    path: string,
    companyId: string,
    email: string,
  ) => {
    const before = (await notifications()).length;
    await http().post(path).send({ companyId, email }).expect(202);
    await vi.waitFor(async () =>
      expect(await notifications()).toHaveLength(before + 1),
    );
    await worker.processDue();
    return transport.sent.at(-1)!.text.match(/token=([\w-]+)/)![1];
  };
  const ACCESS = '/auth/ticket-access-requests';
  const openSession = (token: string) =>
    http().post('/auth/ticket-access-sessions').send({ token });
  const loginToken = (companyId: string, email: string) =>
    requestMail('/auth/customer/login-requests', companyId, email);
  const customerSession = (token: string) =>
    http().post('/auth/customer/sessions').send({ token });
  const probe = (ticketId: string, token: string) =>
    http().get(`/probe/tickets/${ticketId}`).set(bearer(token));
  const claims = (token: string) =>
    JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());

  const addCustomer = async (companyId: string, email: string) =>
    (
      await seed.sql(
        `INSERT INTO customers(company_id,email,full_name)
         VALUES ($1,$2,'C') RETURNING id`,
        [companyId, email],
      )
    )[0].id as string;
  const link = (ticketId: string, customerId: string) =>
    seed.sql('UPDATE tickets SET customer_id=$2 WHERE id=$1', [
      ticketId,
      customerId,
    ]);
  const unused = (companyId: string) =>
    seed.sql(
      `SELECT 1 FROM email_verifications
       WHERE company_id=$1 AND consumed_at IS NULL`,
      [companyId],
    );
  const close = (companyId: string, ticketId: string, employeeId: string) =>
    context.db.transaction(async (m) => {
      await m.query(
        `UPDATE tickets SET status='CLOSED', closed_at=now() WHERE id=$1`,
        [ticketId],
      );
      await m.query(
        `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
         VALUES ($1,$2,'OPEN','CLOSED','USER',$3)`,
        [companyId, ticketId, employeeId],
      );
    });
  const guest = async () => {
    const a = await seed.company();
    const ticket = await seed.ticket(a.id, null);
    const token = await requestMail(ACCESS, a.id, ticket.email);
    return { a, ticket, token };
  };

  describe('Customer', () => {
    it('tek kullanımlık, hash saklanan bağlantı e-postayı doğrular', async () => {
      const a = await seed.company();
      const id = await addCustomer(a.id, 'c@x.com');
      const token = await loginToken(a.id, 'c@x.com');
      const [stored] = await seed.sql(
        'SELECT token_hash FROM email_verifications WHERE company_id=$1',
        [a.id],
      );
      expect(stored.token_hash).not.toContain(token);

      const res = await customerSession(token).expect(201);
      expect(claims(res.body.accessToken)).toMatchObject({
        sub: id,
        companyId: a.id,
        type: 'customer',
      });
      const verified = async () =>
        (
          await seed.sql(
            'SELECT email_verified_at v FROM customers WHERE id=$1',
            [id],
          )
        )[0].v;
      const first = await verified();
      expect(first).not.toBeNull();
      await customerSession(token).expect(401);
      await customerSession('g'.repeat(43)).expect(401);
      await customerSession(await loginToken(a.id, 'c@x.com')).expect(201);
      expect(await verified()).toEqual(first);
    });

    it('eşzamanlı tüketimde tek oturum açılır', async () => {
      const a = await seed.company();
      await addCustomer(a.id, 'c@x.com');
      const token = await loginToken(a.id, 'c@x.com');
      const results = await Promise.all(
        [1, 2, 3, 4].map(() => customerSession(token)),
      );
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    });

    it.each(['customers', 'companies'])(
      'pasif %s ile oturum açılmaz ve eski JWT geçmez',
      async (table) => {
        const a = await seed.company();
        const id = await addCustomer(a.id, 'c@x.com');
        const token = await loginToken(a.id, 'c@x.com');
        const jwt = await seed.bearer(id, a.id, 'customer');
        await seed.sql(`UPDATE ${table} SET is_active=false WHERE id=$1`, [
          table === 'customers' ? id : a.id,
        ]);
        await customerSession(token).expect(401);
        await http().get(`/probe/tickets/${id}`).set(jwt).expect(401);
      },
    );

    it('yalnızca kendi şirketindeki kendi ticketına erişir', async () => {
      const a = await seed.company();
      const b = await seed.company();
      const mine = await seed.ticket(a.id, null);
      const other = await seed.ticket(a.id, null);
      const foreign = await seed.ticket(b.id, null);
      const id = await addCustomer(a.id, mine.email);
      // Aynı adres başka şirkette ayrı hesaptır.
      await addCustomer(b.id, mine.email);
      await link(mine.id, id);
      const res = await customerSession(
        await loginToken(a.id, mine.email),
      ).expect(201);
      const token = res.body.accessToken as string;
      expect(claims(token).sub).toBe(id);

      await probe(mine.id, token).expect(200);
      await probe(other.id, token).expect(404);
      await probe(foreign.id, token).expect(404);
      await probe('bozuk', token).expect(404);
      await http().get('/customers').set(bearer(token)).expect(403);
      await http().get('/categories').set(bearer(token)).expect(403);
      const forged = await seed.bearer(id, b.id, 'customer');
      await http().get(`/probe/tickets/${mine.id}`).set(forged).expect(401);
    });

    it('engelli müşteri giriş yapar ve ticketını görür', async () => {
      const a = await seed.company();
      const ticket = await seed.ticket(a.id, null);
      const id = await addCustomer(a.id, ticket.email);
      await link(ticket.id, id);
      await http().post(`/customers/${id}/block`).set(a.auth).expect(200);
      const res = await customerSession(
        await loginToken(a.id, ticket.email),
      ).expect(201);
      await probe(ticket.id, res.body.accessToken).expect(200);
      await openSession(await requestMail(ACCESS, a.id, ticket.email)).expect(
        201,
      );
    });
  });

  describe('Guest', () => {
    it('token yalnızca açık POST ile tüketilir; JWT 15 dakikalık ve ticketa bağlı', async () => {
      const { a, ticket, token } = await guest();
      const [row] = await seed.sql(
        `SELECT token_hash, ticket_id,
           extract(epoch from expires_at - created_at)::int ttl
         FROM email_verifications WHERE company_id=$1`,
        [a.id],
      );
      expect(row.token_hash).not.toContain(token);
      expect(row.ticket_id).toBe(ticket.id);
      expect(Math.abs(row.ttl - 7 * 86400)).toBeLessThan(5);

      // Bağlantıyı açmak (GET) hiçbir şey tüketmez.
      await http()
        .get(`/auth/ticket-access-sessions?token=${token}`)
        .expect(404);
      expect(await unused(a.id)).toHaveLength(1);

      const res = await openSession(token).expect(201);
      const jwt = res.body.accessToken as string;
      const payload = claims(jwt);
      expect(payload).toMatchObject({
        sub: ticket.id,
        ticketId: ticket.id,
        companyId: a.id,
        type: 'guest',
      });
      expect(payload.exp - payload.iat).toBe(900);
      expect(await unused(a.id)).toHaveLength(0);
      await openSession(token).expect(401);
      await probe(ticket.id, jwt).expect(200);
    });

    it("JWT başka ticket'a ve personel route'larına erişemez", async () => {
      const { a, token } = await guest();
      const same = await seed.ticket(a.id, null);
      const foreign = await seed.ticket((await seed.company()).id, null);
      const jwt = (await openSession(token).expect(201)).body.accessToken;
      await probe(same.id, jwt).expect(404);
      await probe(foreign.id, jwt).expect(404);
      for (const path of [
        '/customers',
        '/users',
        '/categories',
        '/companies',
      ]) {
        await http().get(path).set(bearer(jwt)).expect(403);
      }
    });

    it('token başka oturum türünde kullanılamaz', async () => {
      const { token } = await guest();
      await customerSession(token).expect(401);
      await http().post('/auth/staff/sessions').send({ token }).expect(401);
      await openSession(token).expect(201);
    });

    it('süresi dolmuş token reddedilir', async () => {
      const { a, token } = await guest();
      await seed.sql(
        `UPDATE email_verifications SET created_at = now() - interval '8 days',
           expires_at = now() - interval '1 second' WHERE company_id=$1`,
        [a.id],
      );
      await openSession(token).expect(401);
    });

    it('yeni bağlantı gönderilince eskisi geçersizleşir', async () => {
      const { a, ticket, token } = await guest();
      const next = await requestMail(ACCESS, a.id, ticket.email);
      await openSession(token).expect(401);
      await openSession(next).expect(201);
    });

    it('CLOSED ticket için oturum açılmaz ve yeni bildirim yazılmaz', async () => {
      const { a, ticket, token } = await guest();
      await close(a.id, ticket.id, await seed.user(a.id));
      await openSession(token).expect(401);
      await seed.sql('DELETE FROM email_notifications');
      await http()
        .post(ACCESS)
        .send({ companyId: a.id, email: ticket.email })
        .expect(202);
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(await notifications()).toEqual([]);
    });

    it('ticket kapanınca mevcut misafir JWT reddedilir', async () => {
      const { a, ticket, token } = await guest();
      const jwt = (await openSession(token).expect(201)).body.accessToken;
      await probe(ticket.id, jwt).expect(200);
      await close(a.id, ticket.id, await seed.user(a.id));
      const res = await probe(ticket.id, jwt).expect(401);
      expect(res.body.code).toBe('TICKET_CLOSED');
      expect(JSON.stringify(res.body)).not.toContain(ticket.email);
    });

    it('kapanma nedeni yalnızca geçerli token sahibine söylenir', async () => {
      const { a, ticket, token } = await guest();
      const jwt = (await openSession(token).expect(201)).body.accessToken;
      const other = await seed.company();
      const signer = context.app.get(JwtService, { strict: false });
      const payload = {
        sub: ticket.id,
        ticketId: ticket.id,
        companyId: a.id,
        type: 'guest',
      };
      await close(a.id, ticket.id, await seed.user(a.id));
      const code = async (value: string) =>
        (await probe(ticket.id, value).expect(401)).body.code;

      expect(await code(jwt)).toBe('TICKET_CLOSED');
      // Başka şirket, eski erişim sürümü, süresi dolmuş ve sahte token.
      expect(
        await code(await signer.signAsync({ ...payload, companyId: other.id })),
      ).toBe('UNAUTHORIZED');
      expect(await code(await signer.signAsync({ ...payload, ver: 7 }))).toBe(
        'UNAUTHORIZED',
      );
      expect(
        await code(await signer.signAsync(payload, { expiresIn: -10 })),
      ).toBe('TOKEN_EXPIRED');
      expect(
        await code(
          await new JwtService({ secret: 'x'.repeat(40) }).signAsync(payload),
        ),
      ).toBe('INVALID_TOKEN');
    });

    it('kuyruktaki erişim bağlantısı ticket kapanınca gönderilmez', async () => {
      const a = await seed.company();
      const ticket = await seed.ticket(a.id, null);
      await http()
        .post(ACCESS)
        .send({ companyId: a.id, email: ticket.email })
        .expect(202);
      await vi.waitFor(async () =>
        expect(await notifications()).toHaveLength(1),
      );
      await close(a.id, ticket.id, await seed.user(a.id));
      const sent = transport.sent.length;
      await worker.processDue();

      expect(transport.sent).toHaveLength(sent);
      expect(await notifications()).toMatchObject([{ status: 'FAILED' }]);
      expect(await unused(a.id)).toEqual([]);
    });

    it('pasif şirket için oturum açılmaz ve eski JWT geçmez', async () => {
      const { a, ticket, token } = await guest();
      const jwt = (await openSession(token).expect(201)).body.accessToken;
      const pending = await requestMail(ACCESS, a.id, ticket.email);
      await seed.sql('UPDATE companies SET is_active=false WHERE id=$1', [
        a.id,
      ]);
      await openSession(pending).expect(401);
      await probe(ticket.id, jwt).expect(401);
    });

    it('bilinmeyen adres aynı yanıtı alır', async () => {
      const a = await seed.company();
      const ticket = await seed.ticket(a.id, null);
      const send = (email: string) =>
        http().post(ACCESS).send({ companyId: a.id, email }).expect(202);
      const unknown = await send('yok@x.com');
      const known = await send(ticket.email);
      expect(known.body).toEqual(unknown.body);
      await vi.waitFor(async () =>
        expect(await notifications()).toMatchObject([
          { recipient_email: ticket.email, ticket_id: ticket.id },
        ]),
      );
    });
  });

  describe('JWT ve personel', () => {
    it('sahte, süresi dolmuş, değiştirilmiş ve tutarsız JWT 401', async () => {
      const a = await seed.company();
      const ticket = await seed.ticket(a.id, null);
      const other = await seed.ticket((await seed.company()).id, null);
      const jwt = context.app.get(JwtService, { strict: false });
      const payload = {
        sub: ticket.id,
        ticketId: ticket.id,
        companyId: a.id,
        type: 'guest',
      };
      const valid = await jwt.signAsync(payload);
      await probe(ticket.id, valid).expect(200);
      const [head, , signature] = valid.split('.');
      const body = Buffer.from(
        JSON.stringify({ ...payload, ticketId: other.id }),
      ).toString('base64url');
      const invalid = [
        `${head}.${body}.${signature}`,
        await new JwtService({ secret: 'x'.repeat(40) }).signAsync(payload),
        await jwt.signAsync(payload, { expiresIn: -10 }),
        await jwt.signAsync({ ...payload, ticketId: other.id }),
        await jwt.signAsync({ ...payload, ticketId: undefined }),
        await jwt.signAsync({ ...payload, sub: other.id, ticketId: other.id }),
        await jwt.signAsync({ ...payload, type: 'customer' }),
      ];
      for (const token of invalid) await probe(ticket.id, token).expect(401);
    });

    it('personel girişi çalışır; requester route personele kapalıdır', async () => {
      const a = await seed.company();
      const ticket = await seed.ticket(a.id, null);
      await seed.user(a.id, 'EMPLOYEE', 'emp@x.com');
      const token = await requestMail(
        '/auth/staff/login-requests',
        a.id,
        'emp@x.com',
      );
      const res = await http()
        .post('/auth/staff/sessions')
        .send({ token })
        .expect(201);
      const staff = res.body.accessToken as string;
      await http().get('/customers').set(bearer(staff)).expect(200);
      await probe(ticket.id, staff).expect(403);
      await http().get(`/probe/tickets/${ticket.id}`).set(a.auth).expect(403);
    });
  });
});
