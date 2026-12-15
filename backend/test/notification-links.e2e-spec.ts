import request from 'supertest';
import { RateLimitService } from '../src/common/rate-limit.js';
import {
  MAIL_TRANSPORT,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

const APP = 'https://app.test';

describe('Talep sahibi bildirim bağlantıları (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;
  let seed: ReturnType<typeof seeder>;
  let transport: TestTransport;
  let worker: OutboxWorker;

  beforeAll(async () => {
    context = await createTestApp([], { APP_URL: APP });
    seed = seeder(context);
    transport = context.app.get(MAIL_TRANSPORT, { strict: false });
    worker = context.app.get(OutboxWorker, { strict: false });
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  beforeEach(async () => {
    context.app.get(RateLimitService, { strict: false })['windows'].clear();
    await seed.sql('DELETE FROM email_notifications');
    transport.sent.length = 0;
  });

  const http = () => request(context.app.getHttpServer());

  const addCustomer = async (companyId: string, email: string) => {
    const [{ id }] = await seed.sql(
      `INSERT INTO customers(company_id,email,full_name,email_verified_at,approved_at,approved_by_id)
       SELECT $1,$2,'C',now(),now(),id FROM users WHERE company_id=$1 AND role='FOUNDER'
       RETURNING id`,
      [companyId, email],
    );
    return id as string;
  };

  const setup = async ({ account = false } = {}) => {
    const a = await seed.company();
    const employee = await seed.user(a.id);
    const t = await seed.ticket(a.id, employee);
    let customerId: string | null = null;
    if (account) {
      customerId = await addCustomer(a.id, t.email);
      await seed.sql('UPDATE tickets SET customer_id=$2 WHERE id=$1', [
        t.id,
        customerId,
      ]);
    }
    return { a, t, customerId, staff: await seed.bearer(employee, a.id) };
  };
  type Setup = Awaited<ReturnType<typeof setup>>;

  const reply = (s: Setup) =>
    http()
      .post(`/tickets/${s.t.id}/messages`)
      .set(s.staff)
      .send({ content: 'gizli içerik' })
      .expect(201);
  const close = (s: Setup) =>
    http()
      .patch(`/tickets/${s.t.id}/status`)
      .set(s.staff)
      .send({ status: 'CLOSED' })
      .expect(200);

  /** Kuyruğu gönderir ve alıcının tek e-postasını döndürür. */
  const mailTo = async (email: string) => {
    await worker.processDue();
    const found = transport.sent.filter((m) => m.to === email);
    expect(found).toHaveLength(1);
    expect(found[0].text + found[0].html).not.toMatch(/token|gizli/);
    return found[0];
  };
  const portal = (s: Setup) =>
    `Talebi görüntüle: ${APP}/c/${s.a.id}/tickets/${s.t.id}`;
  const guestPage = (s: Setup) =>
    `Talebi görüntüle: ${APP}/c/${s.a.id}/guest/tickets/${s.t.id}`;
  const staffPage = (s: Setup) =>
    `Talebi görüntüle: ${APP}/c/${s.a.id}/staff/tickets/${s.t.id}`;

  it('yeni yanıt: hesaba bağlı ticket portal, misafir kendi ticket sayfasını alır', async () => {
    const customer = await setup({ account: true });
    await reply(customer);
    const mail = await mailTo(customer.t.email);
    expect(mail.text.split('\n')[1]).toBe(portal(customer));
    expect(mail.html).toContain(
      `href="${APP}/c/${customer.a.id}/tickets/${customer.t.id}"`,
    );

    const guest = await setup();
    await reply(guest);
    expect((await mailTo(guest.t.email)).text.split('\n')[1]).toBe(
      guestPage(guest),
    );
    // Bildirim bağlantısı token üretmez.
    expect(await seed.sql('SELECT 1 FROM email_verifications')).toEqual([]);
  });

  it('pasif müşteri hesabı misafir bağlantısı alır', async () => {
    const s = await setup({ account: true });
    await seed.sql('UPDATE customers SET is_active=false WHERE id=$1', [
      s.customerId,
    ]);
    await reply(s);
    expect((await mailTo(s.t.email)).text.split('\n')[1]).toBe(guestPage(s));
  });

  it('kapanış: müşteri portal bağlantısı alır, misafir bağlantı almaz', async () => {
    const customer = await setup({ account: true });
    await close(customer);
    expect((await mailTo(customer.t.email)).text.split('\n')[1]).toBe(
      portal(customer),
    );

    const guest = await setup();
    await close(guest);
    const mail = await mailTo(guest.t.email);
    expect(mail.text).toBe('Destek talebinizin durumu güncellendi.');
    expect(mail.html).not.toContain('href');
  });

  it('müşterinin açtığı talep için oluşturma e-postası portal bağlantısı taşır', async () => {
    const a = await seed.company();
    const email = 'yeni@x.com';
    const customerId = await addCustomer(a.id, email);
    const [category] = await seed.sql(
      `INSERT INTO categories(company_id,name) VALUES ($1,'Genel') RETURNING id`,
      [a.id],
    );
    const res = await http()
      .post('/tickets')
      .set(await seed.bearer(customerId, a.id, 'customer'))
      .send({ categoryId: category.id, subject: 'gizli', message: 'gizli' })
      .expect(201);
    const mail = await mailTo(email);
    expect(mail.text).toBe(
      `Destek talebiniz oluşturuldu.\nTalebi görüntüle: ${APP}/c/${a.id}/tickets/${res.body.id}`,
    );
  });

  it('çalışana giden müşteri mesajı bildirimi personel bağlantısı taşır', async () => {
    const s = await setup({ account: true });
    await http()
      .post(`/my/tickets/${s.t.id}/messages`)
      .set(await seed.bearer(s.customerId!, s.a.id, 'customer'))
      .send({ content: 'gizli içerik' })
      .expect(201);
    await worker.processDue();
    expect(transport.sent.map((m) => m.text)).toEqual([
      `Size atanmış bir destek talebine müşteriden yeni bir mesaj geldi.\n${staffPage(s)}`,
    ]);
    expect(transport.sent[0].html).toContain(
      `href="${APP}/c/${s.a.id}/staff/tickets/${s.t.id}"`,
    );
  });

  it('atama ve devir bildirimleri token içermeyen personel bağlantısı taşır', async () => {
    const s = await setup();
    const next = 'sonraki@x.com';
    const nextId = await seed.user(s.a.id, 'EMPLOYEE', next);
    await http()
      .patch(`/tickets/${s.t.id}/assignment`)
      .set(s.staff)
      .send({ employeeId: nextId })
      .expect(200);
    const assigned = await mailTo(next);
    expect(assigned.text).toBe(
      `Size yeni bir destek talebi atandı.\n${staffPage(s)}`,
    );
    const [unassigned] = transport.sent.filter((m) => m.to !== next);
    expect(unassigned.text).toBe(
      `Size atanmış bir destek talebi başka bir çalışana devredildi.\n${staffPage(s)}`,
    );
  });

  it('erişim bağlantısı ticket kimliğini taşır ve token tek kullanımlıktır', async () => {
    const s = await setup();
    await http()
      .post('/auth/ticket-access-requests')
      .send({ companyId: s.a.id, email: s.t.email })
      .expect(202);
    // İstek yanıttan sonra kuyruğa alınır.
    await vi.waitFor(async () =>
      expect(await seed.sql('SELECT 1 FROM email_notifications')).toHaveLength(
        1,
      ),
    );
    await worker.processDue();
    const link = /\/ticket-access#token=([\w-]+)&ticket=([\w-]+)/.exec(
      transport.sent[0].text,
    );
    expect(link?.[2]).toBe(s.t.id);

    const send = () =>
      http().post('/auth/ticket-access-sessions').send({ token: link![1] });
    await send().expect(201);
    await send().expect(401);
  });
});
