import request from 'supertest';
import { RateLimitService } from '../src/common/rate-limit.js';
import {
  MAIL_TRANSPORT,
  MailMessage,
  MailTransport,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

const ASSIGNED = 'Deskly: size bir talep atandı';
const UNASSIGNED = 'Deskly: talep devredildi';
const CUSTOMER_MESSAGE = 'Deskly: yeni müşteri mesajı';
const REPLY = 'Deskly: yeni mesaj';

describe('Atama bildirimleri ve outbox (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let worker: OutboxWorker;
  let transport: TestTransport;
  let sequence = 0;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
    worker = context.app.get(OutboxWorker, { strict: false });
    transport = context.app.get(MAIL_TRANSPORT, { strict: false });
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    context.app.get(RateLimitService, { strict: false })['windows'].clear();
    await seed.sql('DELETE FROM email_notifications');
    transport.sent.length = 0;
  });

  afterEach(() => vi.restoreAllMocks());

  const http = () => request(context.app.getHttpServer());

  const employee = async (companyId: string, name = 'U') => {
    const email = `n${++sequence}@x.com`;
    const id = await seed.user(companyId, 'EMPLOYEE', email);
    await seed.sql('UPDATE users SET full_name=$2 WHERE id=$1', [id, name]);
    return { id, email, auth: await seed.bearer(id, companyId) };
  };
  const setup = async () => {
    const a = await seed.company();
    const first = await employee(a.id);
    const second = await employee(a.id);
    const third = await employee(a.id);
    const t = await seed.ticket(a.id, first.id);
    return { a, t, first, second, third };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;
  type Person = Setup['first'];

  /** Varsayılan olarak üçüncü çalışan yapar: kimse kendine atamaz. */
  const assign = (s: Setup, to: Person, by: Person = s.third) =>
    http()
      .patch(`/tickets/${s.t.id}/assignment`)
      .set(by.auth)
      .send({ employeeId: to.id })
      .expect(200);

  const rows = async (s: Setup) =>
    (
      await seed.sql(
        `SELECT type, recipient_email, status, attempts
         FROM email_notifications WHERE ticket_id=$1 ORDER BY created_at, type`,
        [s.t.id],
      )
    ).map(
      (r: {
        type: string;
        recipient_email: string;
        status: string;
        attempts: number;
      }) => [r.type, r.recipient_email, r.status],
    );
  const delivered = () =>
    transport.sent.map((m: MailMessage) => [m.subject, m.to]);
  /** İlk gönderim sırasında `during` çalışır (sağlayıcı çağrısı sürerken). */
  const duringSend = (during: () => PromiseLike<unknown>, fail = false) => {
    const mail: MailTransport = transport;
    const send = mail.send.bind(mail);
    const spy = vi.spyOn(mail, 'send');
    spy.mockImplementationOnce(async (message, key) => {
      await during();
      if (fail) throw new Error('sağlayıcı yok');
      return send(message, key);
    });
    return spy;
  };
  const due = () =>
    seed.sql(
      `UPDATE email_notifications SET next_attempt_at=now()
       WHERE status='PENDING'`,
    );

  it('devirde yeni ve eski çalışan, içeriksiz e-posta alır', async () => {
    const s = await setup();
    await assign(s, s.second);
    expect(await rows(s)).toEqual([
      ['TICKET_ASSIGNED', s.second.email, 'PENDING'],
      ['TICKET_UNASSIGNED', s.first.email, 'PENDING'],
    ]);
    await worker.processDue();

    expect(delivered()).toEqual([
      [ASSIGNED, s.second.email],
      [UNASSIGNED, s.first.email],
    ]);
    const text = transport.sent.map((m) => m.text + m.html).join('');
    expect(text).not.toContain(s.t.email);
    // Metin yalnızca tek cümle ve ticket bağlantısından oluşur.
    for (const mail of transport.sent) {
      expect(mail.text).toMatch(
        new RegExp(
          `^[^\\n]+\\nTalebi görüntüle: \\S+/c/${s.a.id}/staff/tickets/${s.t.id}$`,
        ),
      );
    }
  });

  it('kendine atayana e-posta gitmez; eski atanan bilgilenir', async () => {
    const s = await setup();
    await assign(s, s.second, s.second);
    await worker.processDue();
    expect(delivered()).toEqual([[UNASSIGNED, s.first.email]]);
    const [{ count }] = await seed.sql(
      `SELECT count(*)::int AS count FROM ticket_assignment_history
       WHERE ticket_id=$1`,
      [s.t.id],
    );
    expect(count).toBe(1);
  });

  it('aynı çalışana tekrar atama bildirim üretmez', async () => {
    const s = await setup();
    await assign(s, s.first);
    expect(await rows(s)).toEqual([]);
  });

  it('gönderilmemiş eski atama bildirimi iptal edilir', async () => {
    const s = await setup();
    await assign(s, s.second);
    await assign(s, s.third, s.first);
    await worker.processDue();
    expect(delivered()).toEqual([
      [UNASSIGNED, s.first.email],
      [ASSIGNED, s.third.email],
      [UNASSIGNED, s.second.email],
    ]);
  });

  it('A → B → A → B: her kişi yalnızca güncel bildirimi bir kez alır', async () => {
    const s = await setup();
    await assign(s, s.second);
    await assign(s, s.first);
    await assign(s, s.second);
    await worker.processDue();
    expect(delivered().sort((x, y) => x[0].localeCompare(y[0]))).toEqual([
      [ASSIGNED, s.second.email],
      [UNASSIGNED, s.first.email],
    ]);
  });

  it('atama değiştiren satır doğrudan yazılsa da worker yeniden doğrular', async () => {
    const s = await setup();
    await assign(s, s.second);
    // İptal adımını atlayan bir yazma: yalnızca gönderim anı denetimi kalır.
    await seed.sql('UPDATE tickets SET assignee_id=$2 WHERE id=$1', [
      s.t.id,
      s.third.id,
    ]);
    await worker.processDue();
    expect(delivered()).toEqual([[UNASSIGNED, s.first.email]]);
  });

  it('sahiplenildikten sonra iptal edilen kayıt gönderilmez', async () => {
    const s = await setup();
    await assign(s, s.second);
    // İlk e-posta (second) giderken sıradaki kayıt (first) geçersizleşir.
    duringSend(() => assign(s, s.first));
    await worker.processDue();
    expect(delivered()).toEqual([[ASSIGNED, s.second.email]]);

    transport.sent.length = 0;
    await worker.processDue();
    expect(delivered()).toEqual([
      [ASSIGNED, s.first.email],
      [UNASSIGNED, s.second.email],
    ]);
  });

  it('gönderim sürerken devir kilitlenmez ve telafi edilir', async () => {
    const s = await setup();
    await seed.sql(
      `INSERT INTO email_notifications(company_id,ticket_id,type,recipient_email)
       VALUES ($1,$2,'TICKET_ASSIGNED',$3)`,
      [s.a.id, s.t.id, s.first.email],
    );
    duringSend(() => assign(s, s.second));
    await worker.processDue();
    await worker.processDue();

    // Yoldaki e-posta geri alınamaz; ardından "devredildi" gider.
    expect(delivered()).toEqual([
      [ASSIGNED, s.first.email],
      [ASSIGNED, s.second.email],
      [UNASSIGNED, s.first.email],
    ]);
    expect((await rows(s))[0]).toEqual([
      'TICKET_ASSIGNED',
      s.first.email,
      'SENT',
    ]);
  });

  it('gönderim sürerken iptal edilen kayıt hata sonrası dirilmez', async () => {
    const s = await setup();
    await assign(s, s.second);
    duringSend(() => assign(s, s.third), true);
    await worker.processDue();
    await due();
    await worker.processDue();

    expect((await rows(s))[0]).toEqual([
      'TICKET_ASSIGNED',
      s.second.email,
      'FAILED',
    ]);
    expect(delivered().filter(([, to]) => to === s.second.email)).toEqual([
      [UNASSIGNED, s.second.email],
    ]);
  });

  it('başarısız gönderim aynı idempotency anahtarıyla yeniden denenir', async () => {
    const s = await setup();
    await assign(s, s.second, s.second);
    const spy = duringSend(() => Promise.resolve(), true);
    await worker.processDue();
    expect(await rows(s)).toEqual([
      ['TICKET_UNASSIGNED', s.first.email, 'PENDING'],
    ]);
    // Bekleme süresi dolmadan yeniden denenmez.
    await worker.processDue();
    expect(spy).toHaveBeenCalledTimes(1);

    await due();
    await worker.processDue();
    await worker.processDue();
    expect(spy).toHaveBeenCalledTimes(2);
    const [first, second] = spy.mock.calls.map(([, key]) => key);
    expect(first).toEqual(expect.any(String));
    expect(second).toBe(first);
    expect(delivered()).toEqual([[UNASSIGNED, s.first.email]]);
  });

  it('eşzamanlı worker ve devirler sonunda tutarlı kalır', async () => {
    for (let i = 0; i < 5; i++) {
      const s = await setup();
      const actor = await employee(s.a.id);
      await assign(s, s.second, actor);
      transport.sent.length = 0;
      await Promise.all([
        worker.processDue(),
        assign(s, s.first, actor),
        worker.processDue(),
        assign(s, s.third, actor),
      ]);
      for (let j = 0; j < 3; j++) await worker.processDue();

      const [{ assignee_id }] = await seed.sql(
        'SELECT assignee_id FROM tickets WHERE id=$1',
        [s.t.id],
      );
      const holder = [s.first, s.third].find((p) => p.id === assignee_id)!;
      const pending = await seed.sql(
        `SELECT 1 FROM email_notifications WHERE status='PENDING'`,
      );
      expect(pending).toEqual([]);
      const to = (subject: string) =>
        delivered()
          .filter(([sent]) => sent === subject)
          .map(([, email]) => email);
      // Güncel atanan bilgilenmiş, hiçbir kayıt iki kez gönderilmemiş ve
      // "atandı" alıp ticket'ı elinde tutmayan herkese "devredildi" gitmiş.
      expect(to(ASSIGNED)).toContain(holder.email);
      const [{ count }] = await seed.sql(
        `SELECT count(*)::int AS count FROM email_notifications
         WHERE ticket_id=$1 AND status='SENT'`,
        [s.t.id],
      );
      expect(transport.sent).toHaveLength(count);
      for (const email of to(ASSIGNED).filter((e) => e !== holder.email)) {
        expect(to(UNASSIGNED)).toContain(email);
      }
    }
  });

  // İki worker: send sırasında çağrılan ikinci processDue, ayrı claim yapar.
  const pendingAssigned = (s: Setup) =>
    seed.sql(
      `INSERT INTO email_notifications(company_id,ticket_id,type,recipient_email)
       VALUES ($1,$2,'TICKET_ASSIGNED',$3)`,
      [s.a.id, s.t.id, s.first.email],
    );

  it('BİLİNEN SINIR: iki worker ile eski "atandı" en son teslim edilebilir', async () => {
    const s = await setup();
    await pendingAssigned(s);
    duringSend(async () => {
      await assign(s, s.second);
      await worker.processDue();
    });
    await worker.processDue();

    expect(delivered()).toHaveLength(3);
    expect(delivered().slice(0, 2)).toContainEqual([UNASSIGNED, s.first.email]);
    // Ticket second'dayken first'ün aldığı son e-posta "atandı" olur.
    expect(delivered()[2]).toEqual([ASSIGNED, s.first.email]);
  });

  it.each([
    ['başarılı olursa aynı anahtarla mükerrer gönderir', false, 2],
    ['hata alırsa kayıt SENT kalır', true, 1],
  ])(
    'kiralama aşılıp ikinci worker gönderdikten sonra ilk worker %s',
    async (_, fail, copies) => {
      const s = await setup();
      await pendingAssigned(s);
      const spy = duringSend(async () => {
        await due(); // 60 sn'lik kiralama dolmuş gibi.
        await worker.processDue();
      }, fail);
      await worker.processDue();

      expect(spy).toHaveBeenCalledTimes(2);
      const [first, second] = spy.mock.calls.map(([, key]) => key);
      expect(first).toEqual(expect.any(String));
      expect(second).toBe(first);
      // Test taşıyıcısı anahtara göre tekilleştirmez; bu sağlayıcının işi.
      expect(delivered()).toHaveLength(copies);
      expect(await rows(s)).toEqual([
        ['TICKET_ASSIGNED', s.first.email, 'SENT'],
      ]);
    },
  );

  describe('mesaj bildirimleri', () => {
    const customerPost = async (s: Setup) =>
      http()
        .post(`/my/tickets/${s.t.id}/messages`)
        .set(
          await seed.sign({
            sub: s.t.id,
            ticketId: s.t.id,
            companyId: s.a.id,
            type: 'guest',
          }),
        )
        .send({ content: 'gizli içerik' })
        .expect(201);
    const staffPost = (s: Setup) =>
      http()
        .post(`/tickets/${s.t.id}/messages`)
        .set(s.first.auth)
        .send({ content: 'gizli içerik' })
        .expect(201);
    const sentTo = (email: string) =>
      delivered().filter(([, to]) => to === email);

    it('çalışan ve müşteri ayrı metin alır', async () => {
      const s = await setup();
      await customerPost(s);
      await staffPost(s);
      await worker.processDue();

      expect(sentTo(s.first.email)).toEqual([
        [CUSTOMER_MESSAGE, s.first.email],
      ]);
      expect(sentTo(s.t.email)).toEqual([[REPLY, s.t.email]]);
      const text = (to: string) =>
        transport.sent.find((m) => m.to === to)!.text;
      expect(text(s.first.email)).toMatch(
        new RegExp(
          `^Size atanmış bir destek talebine müşteriden yeni bir mesaj geldi\\.\\nTalebi görüntüle: \\S+/c/${s.a.id}/staff/tickets/${s.t.id}$`,
        ),
      );
      expect(text(s.t.email)).toMatch(
        new RegExp(
          `^Destek talebinize yeni bir mesaj eklendi\\.\\nTalebi görüntüle: \\S+/c/${s.a.id}/guest/tickets/${s.t.id}$`,
        ),
      );
    });

    it('devirden sonra eski çalışana gitmez; müşterininki etkilenmez', async () => {
      const s = await setup();
      await customerPost(s);
      await staffPost(s);
      await assign(s, s.second);
      await worker.processDue();

      expect(sentTo(s.first.email)).toEqual([[UNASSIGNED, s.first.email]]);
      expect(sentTo(s.second.email)).toEqual([[ASSIGNED, s.second.email]]);
      expect(sentTo(s.t.email)).toEqual([[REPLY, s.t.email]]);
    });

    it('ticket aynı çalışana dönerse bekleyen bildirim gider', async () => {
      const s = await setup();
      await customerPost(s);
      await assign(s, s.second);
      await assign(s, s.first);
      await worker.processDue();

      expect(delivered()).toContainEqual([CUSTOMER_MESSAGE, s.first.email]);
    });

    it.each(['deactivate', 'founder'])(
      'otomatik devirde (%s) eski çalışana gitmez',
      async (how) => {
        const s = await setup();
        await customerPost(s);
        await (how === 'founder'
          ? http()
              .patch(`/users/${s.first.id}/role`)
              .set(s.a.auth)
              .send({ role: 'FOUNDER' })
              .expect(200)
          : http().delete(`/users/${s.first.id}`).set(s.a.auth).expect(204));
        await worker.processDue();

        expect(sentTo(s.first.email)).toEqual([]);
        expect(delivered().map(([subject]) => subject)).toEqual([ASSIGNED]);
        expect(await rows(s)).toContainEqual([
          'NEW_MESSAGE',
          s.first.email,
          'FAILED',
        ]);
      },
    );
  });

  it('devir geri alınırsa outbox değişiklikleri de geri alınır', async () => {
    const s = await setup();
    await assign(s, s.second);
    const before = await rows(s);
    await seed.sql(`CREATE FUNCTION test_fail() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.type = 'TICKET_UNASSIGNED' THEN RAISE EXCEPTION 'x'; END IF;
        RETURN NEW;
      END $$`);
    await seed.sql(`CREATE TRIGGER test_fail BEFORE INSERT ON
      email_notifications FOR EACH ROW EXECUTE FUNCTION test_fail()`);
    try {
      await http()
        .patch(`/tickets/${s.t.id}/assignment`)
        .set(s.third.auth)
        .send({ employeeId: s.first.id })
        .expect(500);
    } finally {
      await seed.sql('DROP FUNCTION test_fail() CASCADE');
    }
    // İptal edilen "atandı" kaydı da eski haline döner.
    expect(await rows(s)).toEqual(before);
  });

  it.each(['deactivate', 'founder'])(
    'otomatik devir (%s): yalnızca yeni çalışan bilgilenir',
    async (how) => {
      const s = await setup();
      const closed = await seed.ticket(s.a.id, s.first.id);
      await http()
        .patch(`/tickets/${closed.id}/status`)
        .set(s.first.auth)
        .send({ status: 'CLOSED' })
        .expect(200);
      await seed.sql('DELETE FROM email_notifications');
      await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [
        s.third.id,
      ]);
      await (how === 'founder'
        ? http()
            .patch(`/users/${s.first.id}/role`)
            .set(s.a.auth)
            .send({ role: 'FOUNDER' })
            .expect(200)
        : http().delete(`/users/${s.first.id}`).set(s.a.auth).expect(204));
      await worker.processDue();

      expect(delivered()).toEqual([[ASSIGNED, s.second.email]]);
      expect(await rows(s)).toEqual([
        ['TICKET_ASSIGNED', s.second.email, 'SENT'],
      ]);
      const [{ assignee_id }] = await seed.sql(
        'SELECT assignee_id FROM tickets WHERE id=$1',
        [closed.id],
      );
      expect(assignee_id).toBe(s.first.id);
    },
  );

  it('aktif Employee kalmazsa ticket boş kalır; bildirim üretilmez', async () => {
    const s = await setup();
    await assign(s, s.second);
    await seed.sql('DELETE FROM email_notifications');
    await seed.sql('UPDATE users SET is_active=false WHERE id = ANY($1)', [
      [s.first.id, s.third.id],
    ]);
    await http().delete(`/users/${s.second.id}`).set(s.a.auth).expect(204);
    expect(await rows(s)).toEqual([]);
  });

  it('boşta bekleyen ticket dağıtılınca yeni atanan bilgilenir', async () => {
    const a = await seed.company();
    await seed.ticket(a.id, null);
    await http()
      .post('/users')
      .set(a.auth)
      .send({ email: 'yeni@x.com', fullName: 'Y' })
      .expect(201);
    await worker.processDue();
    expect(delivered()).toEqual([[ASSIGNED, 'yeni@x.com']]);
  });

  describe('GET /users/assignable', () => {
    const list = (auth: Record<string, string>, query = '') =>
      http().get(`/users/assignable${query}`).set(auth);

    it('yalnızca kendi şirketinin aktif Employee’leri, ad sırasıyla', async () => {
      const a = await seed.company();
      const zeynep = await employee(a.id, 'Zeynep');
      const ali = await employee(a.id, 'Ali');
      const pasif = await employee(a.id, 'Pasif');
      await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [
        pasif.id,
      ]);
      await setup();

      const res = await list(ali.auth, `?companyId=${a.id}`).expect(200);
      expect(res.body).toEqual({
        data: [
          { id: ali.id, fullName: 'Ali' },
          { id: zeynep.id, fullName: 'Zeynep' },
        ],
        meta: { page: 1, limit: 10, total: 2, totalPages: 1 },
      });
      const empty = await list(ali.auth, '?page=2').expect(200);
      expect(empty.body.data).toEqual([]);
      await list(ali.auth, '?limit=101').expect(400);
    });

    it('Founder, Customer, Guest ve oturumsuz erişemez', async () => {
      const s = await setup();
      const [{ id }] = await seed.sql(
        `INSERT INTO customers(company_id,email,full_name,email_verified_at)
         VALUES ($1,$2,'C',now()) RETURNING id`,
        [s.a.id, s.t.email],
      );
      const customer = await seed.bearer(id, s.a.id, 'customer');
      const guest = await seed.sign({
        sub: s.t.id,
        ticketId: s.t.id,
        companyId: s.a.id,
        type: 'guest',
      });
      for (const auth of [s.a.auth, customer, guest]) {
        const res = await list(auth).expect(403);
        expect(res.body.code).toBe('FORBIDDEN');
      }
      await list({}).expect(401);
    });

    it('pasif şirket ve pasif çalışan oturumu reddedilir', async () => {
      const s = await setup();
      await seed.sql('UPDATE users SET is_active=false WHERE id=$1', [
        s.second.id,
      ]);
      await list(s.second.auth).expect(401);
      await seed.sql('UPDATE companies SET is_active=false WHERE id=$1', [
        s.a.id,
      ]);
      await list(s.first.auth).expect(401);
    });

    it('Founder’ın çalışan yönetimi değişmez', async () => {
      const s = await setup();
      const res = await http().get('/users').set(s.a.auth).expect(200);
      expect(res.body.meta.total).toBe(4);
      await http().get(`/users/${s.first.id}`).set(s.a.auth).expect(200);
      await http().get('/users').set(s.first.auth).expect(403);
    });
  });
});
