import { fork } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

const ASSIGNED = 'Deskly: size bir talep atandı';
const UNASSIGNED = 'Deskly: talep devredildi';

interface Mail {
  to: string;
  subject: string;
  key: string;
}
type Message = Mail & { event: string; message?: string };

describe('Outbox: iki ayrı worker süreci (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let a: Awaited<ReturnType<typeof startWorker>>;
  let b: Awaited<ReturnType<typeof startWorker>>;
  let sequence = 0;
  /** İki sürecin teslimleri, ana sürece ulaşma sırasıyla. */
  const delivered: Array<Mail & { pid: number }> = [];

  async function startWorker() {
    const root = realpathSync.native('./');
    const child = fork(resolve(root, 'test/utils/outbox-process.mjs'), [], {
      cwd: root,
      execArgv: [],
      // DATABASE_URL, createTestApp'in geçici veritabanıdır.
      env: { ...process.env },
    });
    const events = new EventEmitter();
    child.on('message', (data: Message) => {
      const { event, to, subject, key } = data;
      if (event === 'delivered') {
        delivered.push({ pid: child.pid!, to, subject, key });
      }
      events.emit(event, event === 'error' ? new Error(data.message) : data);
    });
    child.on('exit', (code) => {
      if (code) events.emit('error', new Error(`Worker kapandı: ${code}`));
    });
    await once(events, 'ready');
    return {
      pid: child.pid!,
      run(rounds = 1) {
        const done = once(events, 'done');
        child.send({ cmd: 'run', rounds });
        return done;
      },
      /** İlk e-posta sağlayıcıdayken bekler; `release` ile sonuçlanır. */
      async runUntilSending() {
        const sending = once(events, 'sending');
        const done = once(events, 'done');
        child.send({ cmd: 'run', hold: true });
        const [mail] = (await sending) as [Mail];
        return {
          mail,
          async release(fail = false) {
            child.send({ cmd: 'release', fail });
            await done;
          },
        };
      },
      stop: () => child.disconnect(),
    };
  }

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
    [a, b] = await Promise.all([startWorker(), startWorker()]);
  }, 60_000);

  afterAll(async () => {
    a?.stop();
    b?.stop();
    await context.close();
  });

  beforeEach(async () => {
    await seed.sql('DELETE FROM email_notifications');
    delivered.length = 0;
  });

  const employee = async (companyId: string) => {
    const email = `p${++sequence}@x.com`;
    const id = await seed.user(companyId, 'EMPLOYEE', email);
    return { id, email, auth: await seed.bearer(id, companyId) };
  };
  const setup = async () => {
    const company = await seed.company();
    const first = await employee(company.id);
    const second = await employee(company.id);
    const t = await seed.ticket(company.id, first.id);
    return { company, t, first, second };
  };
  const pendingAssigned = async (
    companyId: string,
    ticketId: string,
    email: string,
  ) => {
    await seed.sql(
      `INSERT INTO email_notifications(company_id,ticket_id,type,recipient_email)
       VALUES ($1,$2,'TICKET_ASSIGNED',$3)`,
      [companyId, ticketId, email],
    );
  };
  const rows = () =>
    seed.sql(
      `SELECT recipient_email AS "to", type, status, attempts, last_error
       FROM email_notifications ORDER BY created_at, type`,
    );
  /** İki süreç de claim sorgusunda bekletilip aynı anda serbest bırakılır. */
  const together = async (rounds = 1) => {
    const gate = context.db.createQueryRunner();
    await gate.startTransaction();
    await gate.query('LOCK TABLE email_notifications IN EXCLUSIVE MODE');
    const runs = [a.run(rounds), b.run(rounds)];
    try {
      await vi.waitFor(
        async () => {
          const [{ waiting }] = await seed.sql(
            `SELECT count(*)::int AS waiting FROM pg_locks
             WHERE relation='email_notifications'::regclass AND NOT granted
             AND database=(SELECT oid FROM pg_database
                           WHERE datname=current_database())`,
          );
          expect(waiting).toBe(2);
        },
        { timeout: 10_000 },
      );
    } finally {
      await gate.commitTransaction();
      await gate.release();
    }
    await Promise.all(runs);
  };

  it('iki worker gerçekten ayrı süreçlerdir', () => {
    expect(new Set([process.pid, a.pid, b.pid]).size).toBe(3);
  });

  it('BİLİNEN SINIR: devirden sonra eski "atandı" en son teslim edilir', async () => {
    const s = await setup();
    await pendingAssigned(s.company.id, s.t.id, s.first.email);
    const held = await a.runUntilSending();

    const actor = await employee(s.company.id);
    await request(context.app.getHttpServer())
      .patch(`/tickets/${s.t.id}/assignment`)
      .set(actor.auth)
      .send({ employeeId: s.second.id })
      .expect(200);
    await b.run();
    await held.release();

    const order = delivered.map((m) => [m.pid, m.subject, m.to]);
    expect(order).toHaveLength(3);
    expect(order.slice(0, 2)).toEqual(
      expect.arrayContaining([
        [b.pid, ASSIGNED, s.second.email],
        [b.pid, UNASSIGNED, s.first.email],
      ]),
    );
    // Ticket second'dayken first'ün aldığı son e-posta "atandı" olur.
    expect(order[2]).toEqual([a.pid, ASSIGNED, s.first.email]);
  });

  it.each([
    ['başarılı olursa aynı anahtarla ikinci kez teslim eder', false, 2],
    ['geç hata alırsa kayıt SENT kalır', true, 1],
  ])(
    'kiralama dolup ikinci süreç gönderince ilk süreç %s',
    async (_, fail, copies) => {
      const s = await setup();
      await pendingAssigned(s.company.id, s.t.id, s.first.email);
      const held = await a.runUntilSending();

      // Kiralama sürerken diğer süreç kaydı alamaz.
      await b.run();
      expect(delivered).toEqual([]);
      // 60 sn beklemek yerine kiralamanın bitişi geçmişe çekilir.
      await seed.sql('UPDATE email_notifications SET next_attempt_at=now()');
      await b.run();
      expect(delivered.map((m) => [m.pid, m.key])).toEqual([
        [b.pid, held.mail.key],
      ]);
      await held.release(fail);

      expect(delivered).toHaveLength(copies);
      expect(new Set(delivered.map((m) => m.key))).toEqual(
        new Set([held.mail.key]),
      );
      expect(await rows()).toEqual([
        {
          to: s.first.email,
          type: 'TICKET_ASSIGNED',
          status: 'SENT',
          attempts: 2,
          last_error: null,
        },
      ]);
    },
  );

  it('aynı kaydı aynı anda isteyen iki süreçten yalnızca biri gönderir', async () => {
    const s = await setup();
    for (let i = 1; i <= 10; i++) {
      await pendingAssigned(s.company.id, s.t.id, s.first.email);
      await together();
      expect(delivered).toHaveLength(i);
    }
    const sent = await rows();
    expect(sent.map((r: { attempts: number }) => r.attempts)).toEqual(
      Array(10).fill(1),
    );
  });

  it('kuyruğu aynı anda boşaltan iki süreç hiçbir kaydı iki kez göndermez', async () => {
    const s = await setup();
    for (let i = 0; i < 40; i++) {
      const t = await seed.ticket(s.company.id, s.first.id);
      await pendingAssigned(s.company.id, t.id, s.first.email);
    }
    await together(6);

    expect(delivered).toHaveLength(40);
    expect(new Set(delivered.map((m) => m.key)).size).toBe(40);
    expect(new Set(delivered.map((m) => m.pid))).toEqual(
      new Set([a.pid, b.pid]),
    );
    const [{ sent }] = await seed.sql(
      `SELECT count(*)::int AS sent FROM email_notifications
       WHERE status='SENT' AND attempts=1`,
    );
    expect(sent).toBe(40);
  });
});
