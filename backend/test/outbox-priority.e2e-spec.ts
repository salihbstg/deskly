import {
  MAIL_TRANSPORT,
  MailTransport,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

/** Token taşıyan (süreli ve beklenen) bildirim türleri. */
const URGENT = [
  'STAFF_LOGIN',
  'CUSTOMER_LOGIN',
  'TICKET_VERIFICATION',
  'TICKET_ACCESS_LINK',
];

describe('Outbox önceliği (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let worker: OutboxWorker;
  let transport: TestTransport;
  let company: string;
  let ticket: string;
  let assignee: string;
  let sequence = 0;

  beforeAll(async () => {
    context = await createTestApp();
    seed = seeder(context);
    worker = context.app.get(OutboxWorker, { strict: false });
    transport = context.app.get(MAIL_TRANSPORT, { strict: false });
    company = (await seed.company()).id;
    assignee = 'calisan@x.com';
    const id = await seed.user(company, 'EMPLOYEE', assignee);
    ticket = (await seed.ticket(company, id)).id;
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    await seed.sql('DELETE FROM email_notifications');
    transport.sent.length = 0;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Atama bildirimi ticket'ın sahibine, diğerleri ayrı adreslere yazılır. */
  const queue = async (type: string, count: number, ageSeconds = 0) => {
    const rows: { id: string; to: string }[] = [];
    for (let i = 0; i < count; i++) {
      const ticketless = !['TICKET_ASSIGNED', 'TICKET_ACCESS_LINK'].includes(
        type,
      );
      const to = type === 'TICKET_ASSIGNED' ? assignee : `u${++sequence}@x.com`;
      const [{ id }] = (await seed.sql(
        `INSERT INTO email_notifications(company_id,ticket_id,type,recipient_email,created_at)
         VALUES ($1,$2,$3::notification_type_enum,$4,
                 now() - make_interval(secs => $5))
         RETURNING id`,
        [company, ticketless ? null : ticket, type, to, ageSeconds],
      )) as { id: string }[];
      rows.push({ id, to });
    }
    return rows;
  };
  /** Gönderim sırasıyla her e-postanın öncelik sınıfı. */
  const sent = () =>
    transport.sent.map((m) => (m.to === assignee ? 'atama' : 'öncelikli'));
  const times = (label: string, count: number) =>
    Array<string>(count).fill(label);
  const statuses = () =>
    seed.sql(
      `SELECT status::text, attempts, count(*)::int n FROM email_notifications
       GROUP BY 1,2 ORDER BY 1,2`,
    );

  it('eski atama yığınının ardından gelen giriş ve doğrulama e-postaları önce gider', async () => {
    await queue('TICKET_ASSIGNED', 30, 600);
    for (const type of URGENT) await queue(type, 1);

    await worker.processDue();

    expect(sent()).toEqual([...times('öncelikli', 4), ...times('atama', 6)]);
  });

  it('öncelikli kuyruk doluyken de her turda atama bildirimleri ilerler', async () => {
    await queue('STAFF_LOGIN', 20, 60);
    await queue('TICKET_ASSIGNED', 5);

    await worker.processDue();
    expect(sent()).toEqual([...times('öncelikli', 8), ...times('atama', 2)]);

    await worker.processDue();
    await worker.processDue();
    expect(transport.sent).toHaveLength(25);
  });

  it.each(['STAFF_LOGIN', 'TICKET_ASSIGNED'])(
    'yalnızca %s varken tur en eski 10 kaydı birer kez gönderir',
    async (type) => {
      // Ekleme sırası yaş sırasıdır: ilk 10 kayıt gitmeli, son 2 beklemeli.
      const queued = await queue(type, 12);
      const send = vi.spyOn(transport as MailTransport, 'send');

      await worker.processDue();

      // Idempotency anahtarı kayıt kimliğidir; token'lı e-postada anahtar
      // olmadığı için kayıt, tekil alıcı adresinden bulunur.
      const sentIds = send.mock.calls.map(
        ([mail, key]) => key ?? queued.find((q) => q.to === mail.to)!.id,
      );
      const byId = (a: string, b: string) => a.localeCompare(b);
      expect(sentIds.sort(byId)).toEqual(
        queued
          .slice(0, 10)
          .map((q) => q.id)
          .sort(byId),
      );
      expect(await statuses()).toEqual([
        { status: 'PENDING', attempts: 0, n: 2 },
        { status: 'SENT', attempts: 1, n: 10 },
      ]);
    },
  );

  it('eşzamanlı işçiler karışık kuyrukta her kaydı bir kez gönderir', async () => {
    await queue('STAFF_LOGIN', 15);
    await queue('TICKET_ASSIGNED', 15);

    for (let round = 0; round < 3; round++) {
      await Promise.all([
        worker.processDue(),
        worker.processDue(),
        worker.processDue(),
      ]);
    }

    expect(transport.sent).toHaveLength(30);
    expect(await statuses()).toEqual([{ status: 'SENT', attempts: 1, n: 30 }]);
  });
});
