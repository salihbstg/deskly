import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { hashPassword } from '../src/security/password.js';
import { SessionService } from '../src/security/services/session.service.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

type Context = Awaited<ReturnType<typeof createTestApp>>;
type Type = 'account' | 'guest';

const PASSWORD = 'cok-guclu-parola-123';

const DAY = 86_400;
const APP_ORIGIN = 'https://deskly.example';
const sha = (raw: string) => createHash('sha256').update(raw).digest('hex');
const claims = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as {
    sub: string;
    type: string;
    sid: string;
    exp: number;
    iat: number;
  };

describe('Sunucu taraflı oturumlar (e2e)', () => {
  let context: Context;
  let seed: ReturnType<typeof seeder>;
  let ips = 0;
  let passwordHash: string;

  beforeAll(async () => {
    context = await createTestApp([], {
      TRUST_PROXY: 'loopback',
      APP_URL: APP_ORIGIN,
      CORS_ORIGINS: 'https://panel.example',
    });
    seed = seeder(context);
    passwordHash = await hashPassword(PASSWORD);
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  const http = () => request(context.app.getHttpServer());
  /** Her istek ayrı IP'den gelir; giriş sınırı testleri birbirine karışmaz. */
  const ip = () => `198.51.${Math.floor(++ips / 250)}.${ips % 250}`;
  const post = (path: string, headers: Record<string, string> = {}) =>
    http().post(path).set('X-Forwarded-For', ip()).set(headers);
  const csrf = { 'X-Deskly-CSRF': '1' };
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const me = (token: string) =>
    http()
      .get(claims(token).type === 'account' ? '/auth/account/me' : '/me')
      .set(bearer(token));

  const loginToken = async (
    companyId: string,
    email: string,
    purpose: string,
    ticketId: string | null = null,
  ) => {
    const raw = randomBytes(32).toString('base64url');
    await seed.sql(
      `INSERT INTO email_verifications(company_id,email,purpose,token_hash,ticket_id,expires_at)
       VALUES ($1,$2,$3,$4,$5,now() + interval '10 minutes')`,
      [companyId, email, purpose, sha(raw), ticketId],
    );
    return raw;
  };

  const setCookie = (res: request.Response): string | undefined =>
    (res.headers['set-cookie'] as unknown as string[] | undefined)?.[0];
  /** "ad=değer" bölümü. */
  const cookieOf = (res: request.Response) => setCookie(res)!.split(';')[0];

  /** Üyeliğin adresiyle parolalı hesap açar ve üyeliği bağlar. */
  const withAccount = async (
    table: 'users' | 'customers',
    id: string,
    email: string,
  ) => {
    await seed.sql(
      `INSERT INTO accounts(email,password_hash,email_verified_at)
       VALUES ($1,$2,now())`,
      [email, passwordHash],
    );
    await seed.sql(
      `UPDATE ${table} SET account_id=(SELECT id FROM accounts WHERE email=$2) WHERE id=$1`,
      [id, email],
    );
  };
  /**
   * Hesap girişi ve üyelik bağlamı. `access` ve `cookie` hesap oturumunundur;
   * `member` aynı oturumdan türeyen üyelik token'ıdır.
   */
  const signInAs = async (
    email: string,
    type: 'staff' | 'customer',
    companyId: string,
    headers: Record<string, string> = csrf,
  ) => {
    const res = await post('/auth/account/sessions', headers)
      .send({ email, password: PASSWORD })
      .expect(201);
    const access = res.body.accessToken as string;
    const chosen = await post('/auth/context', bearer(access))
      .send({ type, companyId })
      .expect(200);
    return {
      res,
      access,
      member: chosen.body.accessToken as string,
      cookie: setCookie(res) && cookieOf(res),
    };
  };

  const staff = async (companyId?: string) => {
    const company = companyId ? undefined : await seed.company();
    const id = companyId ?? company!.id;
    const email = `s${randomUUID()}@x.com`;
    const userId = await seed.user(id, 'EMPLOYEE', email);
    await withAccount('users', userId, email);
    const signIn = (headers?: Record<string, string>) =>
      signInAs(email, 'staff', id, headers);
    return { companyId: id, company, userId, email, signIn };
  };

  const customer = async () => {
    const company = await seed.company();
    const email = `c${randomUUID()}@x.com`;
    const [{ id }] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name) VALUES ($1,$2,'C') RETURNING id`,
      [company.id, email],
    );
    await withAccount('customers', id, email);
    const signIn = () => signInAs(email, 'customer', company.id);
    return { companyId: company.id, company, id: id as string, signIn };
  };

  const guest = async (companyId?: string) => {
    const company = companyId ? undefined : await seed.company();
    const id = companyId ?? company!.id;
    const ticket = await seed.ticket(id, null);
    const token = await loginToken(
      id,
      ticket.email,
      'TICKET_ACCESS',
      ticket.id,
    );
    const res = await post('/auth/ticket-access-sessions', csrf)
      .send({ token })
      .expect(201);
    const access = res.body.accessToken as string;
    return {
      companyId: id,
      ticketId: ticket.id,
      access,
      cookie: cookieOf(res),
      res,
    };
  };

  const refresh = (
    cookie: string,
    type: Type = 'account',
    ticketId?: string,
    headers: Record<string, string> = csrf,
  ) =>
    post('/auth/refresh', { ...headers, Cookie: cookie }).send({
      type,
      ticketId,
    });

  const session = async (access: string) => {
    const [row] = await seed.sql('SELECT * FROM auth_sessions WHERE id=$1', [
      claims(access).sid,
    ]);
    return row;
  };
  /** Zamanı ilerletmek yerine kaydı geçmişe taşır. */
  const age = (access: string, column: string) =>
    seed.sql(
      `UPDATE auth_sessions SET ${column} = now() - interval '1 minute' WHERE id=$1`,
      [claims(access).sid],
    );
  const expireGrace = (cookie: string) =>
    seed.sql(
      `UPDATE refresh_tokens SET used_at = now() - interval '1 minute' WHERE token_hash=$1`,
      [sha(cookie.split('=')[1])],
    );

  describe('giriş', () => {
    it('çerez güvenli bayraklarla yazılır, access token 15 dakikadır', async () => {
      const { signIn } = await staff();
      const { res, access, cookie } = await signIn();

      const header = setCookie(res)!;
      expect(header).toMatch(/^deskly_rt_account=[\w-]{43};/);
      for (const flag of [
        'HttpOnly',
        'Secure',
        'SameSite=Strict',
        'Path=/api/auth',
        `Max-Age=${30 * DAY}`,
      ]) {
        expect(header).toContain(flag);
      }
      expect(res.body).toEqual({ accessToken: access, tokenType: 'Bearer' });
      const { exp, iat } = claims(access);
      expect(exp - iat).toBe(15 * 60);
      await me(access).expect(200);

      // Veritabanında ham token yoktur.
      const rows = await seed.sql(
        'SELECT token_hash FROM refresh_tokens WHERE session_id=$1',
        [claims(access).sid],
      );
      expect(rows).toEqual([{ token_hash: sha(cookie!.split('=')[1]) }]);
    });

    it.each([
      ['CSRF başlığı yoksa', {}],
      ['yabancı Origin ile', { ...csrf, Origin: 'https://kotu.example' }],
    ])('%s çerez yazılmaz; access token yine döner', async (_, headers) => {
      const { signIn } = await staff();
      const { res, access } = await signIn(headers);
      expect(setCookie(res)).toBeUndefined();
      await me(access).expect(200);
    });

    it('aynı tarayıcıdaki yeni giriş önceki oturumu kapatır', async () => {
      const first = await staff();
      const second = await staff();
      const old = await first.signIn();
      const next = await second.signIn({ ...csrf, Cookie: old.cookie! });

      await me(old.access).expect(401);
      await me(next.access).expect(200);
    });
  });

  describe('yenileme', () => {
    it('token döner: yeni çerez ve access token verilir', async () => {
      const { signIn } = await staff();
      const first = await signIn();

      const res = await refresh(first.cookie!).expect(200);
      const next = cookieOf(res);
      expect(next).not.toBe(first.cookie);
      await me(res.body.accessToken).expect(200);
      expect(claims(res.body.accessToken).sid).toBe(claims(first.access).sid);
      await refresh(next).expect(200);
    });

    it('eşzamanlı yenilemeler oturumu düşürmez, tek yeni çerez çıkar', async () => {
      const { signIn } = await staff();
      const first = await signIn();

      const results = await Promise.all(
        [1, 2, 3].map(() => refresh(first.cookie!)),
      );
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      const issued = results.filter((r) => setCookie(r));
      expect(issued).toHaveLength(1);
      await refresh(cookieOf(issued[0])).expect(200);
      expect((await session(first.access)).revoked_at).toBeNull();
    });

    it('tolerans sonrası yeniden kullanım tüm oturumu iptal eder', async () => {
      const { signIn } = await staff();
      const first = await signIn();
      const rotated = await refresh(first.cookie!).expect(200);
      await expireGrace(first.cookie!);

      await refresh(first.cookie!).expect(401);
      // Çalınan zincirin güncel halkası ve access token'ları da geçmez.
      await refresh(cookieOf(rotated)).expect(401);
      await me(rotated.body.accessToken).expect(401);
      await me(first.access).expect(401);
      expect((await session(first.access)).revoke_reason).toBe('REUSE');
    });

    it.each([
      ['başlık yok', {}],
      ['yabancı Origin', { ...csrf, Origin: 'https://kotu.example' }],
      [
        'başka site',
        {
          ...csrf,
          Origin: 'https://kotu.example',
          'Sec-Fetch-Site': 'same-site',
        },
      ],
    ])('CSRF: %s 403 verir ve token harcanmaz', async (_, headers) => {
      const { signIn } = await staff();
      const { cookie } = await signIn();

      await refresh(cookie!, 'account', undefined, headers).expect(403);
      await post('/auth/logout', { ...headers, Cookie: cookie! })
        .send({ type: 'account' })
        .expect(403);
      await refresh(cookie!).expect(200);
    });

    it.each([
      ['APP_URL', { Origin: APP_ORIGIN }],
      ['CORS_ORIGINS', { Origin: 'https://panel.example' }],
      [
        'aynı origin proxy',
        { Origin: 'http://localhost:5173', 'Sec-Fetch-Site': 'same-origin' },
      ],
    ])('CSRF: %s kabul edilir', async (_, headers) => {
      const { signIn } = await staff();
      const { cookie } = await signIn();
      await refresh(cookie!, 'account', undefined, {
        ...csrf,
        ...headers,
      }).expect(200);
    });

    it('izinli ayrı origin çerez gönderebilir', async () => {
      const res = await http()
        .options('/auth/refresh')
        .set('Origin', 'https://panel.example')
        .set('Access-Control-Request-Method', 'POST');
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('çerezsiz, bilinmeyen veya geçersiz kapsamlı istek reddedilir', async () => {
      await post('/auth/refresh', csrf).send({ type: 'account' }).expect(401);
      await refresh('deskly_rt_account=uydurma').expect(401);
      await post('/auth/refresh', csrf).send({ type: 'admin' }).expect(400);
      await post('/auth/refresh', csrf).send({ type: 'guest' }).expect(400);
    });

    it('türler karışmaz: hesap çerezi misafir oturumu sayılmaz', async () => {
      const { signIn } = await staff();
      const { cookie, access } = await signIn();
      const value = cookie!.split('=')[1];

      const other = randomUUID();
      await refresh(`deskly_rt_guest_${other}=${value}`, 'guest', other).expect(
        401,
      );
      // Yanlış türle deneme oturuma dokunmaz.
      expect((await session(access)).revoked_at).toBeNull();
      await refresh(cookie!).expect(200);
    });

    it('üyelik tokenı hesap oturumu iptal edilince geçmez', async () => {
      const { signIn } = await staff();
      const { cookie, access, member } = await signIn();
      await me(member).expect(200);
      await post('/auth/logout', { ...csrf, Cookie: cookie! })
        .send({ type: 'account' })
        .expect(204);
      await me(member).expect(401);
      await me(access).expect(401);
    });
  });

  describe('süre', () => {
    it.each(['idle_expires_at', 'absolute_expires_at'])(
      '%s geçince access ve refresh reddedilir',
      async (column) => {
        const { signIn } = await staff();
        const { cookie, access } = await signIn();
        await age(access, column);

        await me(access).expect(401);
        await refresh(cookie!).expect(401);
      },
    );

    it('idle süresi absolute sınırını aşamaz', async () => {
      const { signIn } = await staff();
      const { cookie, access } = await signIn();
      await seed.sql(
        `UPDATE auth_sessions SET absolute_expires_at = now() + interval '1 hour' WHERE id=$1`,
        [claims(access).sid],
      );

      const res = await refresh(cookie!).expect(200);
      const maxAge = Number(/Max-Age=(\d+)/.exec(setCookie(res)!)![1]);
      expect(maxAge).toBeLessThanOrEqual(3600);
      const row = await session(access);
      expect(row.idle_expires_at).toEqual(row.absolute_expires_at);
    });

    it.each([
      ['account', 30, 90],
      ['guest', 7, 30],
    ])('%s oturum süreleri', async (type, idle, absolute) => {
      const { access } =
        type === 'guest' ? await guest() : await (await staff()).signIn();
      const row = await session(access);
      const days = (end: Date) =>
        Math.round((end.getTime() - row.last_used_at.getTime()) / DAY / 1000);
      expect(days(row.idle_expires_at)).toBe(idle);
      expect(days(row.absolute_expires_at)).toBe(absolute);
    });

    it('süresi dolmuş access token TOKEN_EXPIRED verir, yenilenebilir', async () => {
      const { signIn } = await staff();
      const { cookie, access } = await signIn();
      const expired = await context.app
        .get(JwtService, { strict: false })
        .signAsync(
          { sub: claims(access).sub, type: 'account', sid: claims(access).sid },
          { expiresIn: -10 },
        );

      const res = await me(expired).expect(401);
      expect(res.body.code).toBe('TOKEN_EXPIRED');
      await refresh(cookie!).expect(200);
    });

    it('temizlik yalnızca saklama süresi geçmiş oturumları siler', async () => {
      const { signIn } = await staff();
      const old = await signIn();
      const recent = await signIn();
      await seed.sql(
        `UPDATE auth_sessions SET revoked_at = now() - interval '8 days' WHERE id=$1`,
        [claims(old.access).sid],
      );
      await age(recent.access, 'idle_expires_at');

      await context.app.get(SessionService, { strict: false }).cleanup();

      expect(await session(old.access)).toBeUndefined();
      expect(await session(recent.access)).toBeDefined();
    });
  });

  describe('çıkış ve cihazlar', () => {
    const logout = (
      cookie: string,
      type: Type = 'account',
      ticketId?: string,
    ) =>
      post('/auth/logout', { ...csrf, Cookie: cookie }).send({
        type,
        ticketId,
      });
    const list = (access: string) =>
      http().get('/auth/sessions').set(bearer(access));
    const revoke = (access: string, id = '') =>
      http()
        .delete(`/auth/sessions${id && `/${id}`}`)
        .set(bearer(access));

    it('logout oturumu iptal eder ve çerezi temizler', async () => {
      const { signIn } = await staff();
      const { cookie, access } = await signIn();

      const res = await logout(cookie!).expect(204);
      expect(setCookie(res)).toMatch(/^deskly_rt_account=;.*Path=\/api\/auth/);
      await me(access).expect(401);
      await refresh(cookie!).expect(401);
      // Tekrarlanan çıkış ve çerezsiz çıkış hata vermez.
      await logout(cookie!).expect(204);
      await post('/auth/logout', csrf).send({ type: 'account' }).expect(204);
    });

    it('cihazlar listelenir; tek cihaz iptali diğerini etkilemez', async () => {
      const { signIn } = await staff();
      const phone = await signIn({ ...csrf, 'User-Agent': 'phone' });
      const laptop = await signIn({ ...csrf, 'User-Agent': 'laptop' });

      const res = await list(laptop.access).expect(200);
      expect(
        res.body.map((s: { userAgent: string; current: boolean }) => [
          s.userAgent,
          s.current,
        ]),
      ).toEqual([
        ['laptop', true],
        ['phone', false],
      ]);
      expect(Object.keys(res.body[0]).sort()).toEqual([
        'createdAt',
        'current',
        'id',
        'lastUsedAt',
        'userAgent',
      ]);

      await revoke(laptop.access, claims(phone.access).sid).expect(204);
      await me(phone.access).expect(401);
      await refresh(phone.cookie!).expect(401);
      await me(laptop.access).expect(200);
      expect((await list(laptop.access)).body).toHaveLength(1);
    });

    it('tüm cihazlardan çıkış yalnızca kendi hesabını kapatır', async () => {
      const mine = await staff();
      const colleague = await staff(mine.companyId);
      const a = await mine.signIn();
      const b = await mine.signIn();
      const other = await colleague.signIn();

      const res = await revoke(a.access).expect(204);
      expect(setCookie(res)).toMatch(/^deskly_rt_account=;/);
      for (const closed of [a, b]) {
        await me(closed.access).expect(401);
        await refresh(closed.cookie!).expect(401);
      }
      await me(other.access).expect(200);
    });

    it('başkasının oturumu iptal edilemez, listelenmez', async () => {
      const mine = await staff();
      const colleague = await staff(mine.companyId);
      const stranger = await staff();
      const client = await customer();
      const me1 = await mine.signIn();
      const targets = [
        await colleague.signIn(),
        await stranger.signIn(),
        await client.signIn(),
      ];

      for (const target of targets) {
        await revoke(me1.access, claims(target.access).sid).expect(404);
        await me(target.access).expect(200);
      }
      expect((await list(me1.access)).body).toHaveLength(1);
      await revoke(me1.access, 'x').expect(400);
    });

    it('müşteri de cihazlarını yönetir; misafir yönetemez', async () => {
      const client = await customer();
      const one = await client.signIn();
      const two = await client.signIn();
      expect((await list(two.access).expect(200)).body).toHaveLength(2);
      await revoke(two.access).expect(204);
      await me(one.access).expect(401);

      const visitor = await guest();
      await list(visitor.access).expect(403);
      await revoke(visitor.access).expect(403);
      await me(visitor.access).expect(200);
    });
  });

  describe('erişim kaybı', () => {
    it('pasifleştirme üyeliği hemen kapatır; hesap oturumu sürer', async () => {
      const target = await staff();
      const { cookie, member } = await target.signIn();
      const auth = target.company!.auth;
      const url = `/users/${target.userId}`;

      await http().delete(url).set(auth).expect(204);
      await me(member).expect(401);
      const { body } = await refresh(cookie!).expect(200);
      await post('/auth/context', bearer(body.accessToken))
        .send({ type: 'staff', companyId: target.companyId })
        .expect(404);

      await http().post(`${url}/activate`).set(auth).expect(200);
      await me(member).expect(200);
    });

    it('şirket pasifken üyelik tokenı geçmez', async () => {
      const target = await staff();
      const { member } = await target.signIn();
      await seed.sql('UPDATE companies SET is_active=false WHERE id=$1', [
        target.companyId,
      ]);
      await me(member).expect(401);
    });

    it.each(['session_version = session_version + 1', 'is_active = false'])(
      'müşteri %s olunca üyelik tokenı geçmez',
      async (change) => {
        const client = await customer();
        const { member } = await client.signIn();
        await me(member).expect(200);
        await seed.sql(`UPDATE customers SET ${change} WHERE id=$1`, [
          client.id,
        ]);
        await me(member).expect(401);
      },
    );
  });

  describe('misafir sınırları', () => {
    it('her ticket ayrı çerezdir ve yalnızca kendi ticketını açar', async () => {
      const one = await guest();
      const two = await guest(one.companyId);
      expect(setCookie(one.res)).toContain(`deskly_rt_guest_${one.ticketId}=`);

      const res = await refresh(one.cookie, 'guest', one.ticketId).expect(200);
      expect((await me(res.body.accessToken).expect(200)).body.ticketId).toBe(
        one.ticketId,
      );
      // Başka ticket'ın çerez adıyla sunulan token geçmez.
      const forged = `deskly_rt_guest_${two.ticketId}=${cookieOf(res).split('=')[1]}`;
      await refresh(forged, 'guest', two.ticketId).expect(401);
      await http()
        .get(`/tickets/${two.ticketId}`)
        .set(bearer(res.body.accessToken))
        .expect((r) => expect(r.status).toBeGreaterThanOrEqual(401));
    });

    it('access_version artınca yenileme reddedilir', async () => {
      const visitor = await guest();
      await seed.sql(
        'UPDATE tickets SET access_version = access_version + 1 WHERE id=$1',
        [visitor.ticketId],
      );
      await me(visitor.access).expect(401);
      const res = await refresh(
        visitor.cookie,
        'guest',
        visitor.ticketId,
      ).expect(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });

    it('kapanan ticket yenilemede TICKET_CLOSED verir', async () => {
      const visitor = await guest();
      const employeeId = await seed.user(visitor.companyId);
      await context.db.transaction(async (m) => {
        await m.query(
          `UPDATE tickets SET status='CLOSED', closed_at=now() WHERE id=$1`,
          [visitor.ticketId],
        );
        await m.query(
          `INSERT INTO ticket_status_history(company_id,ticket_id,previous_status,new_status,actor_type,changed_by_user_id)
           VALUES ($1,$2,'OPEN','CLOSED','USER',$3)`,
          [visitor.companyId, visitor.ticketId, employeeId],
        );
      });

      const res = await refresh(
        visitor.cookie,
        'guest',
        visitor.ticketId,
      ).expect(401);
      expect(res.body.code).toBe('TICKET_CLOSED');
    });
  });
});
