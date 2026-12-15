import {
  MAIL_TRANSPORT,
  TestTransport,
} from '../src/email/mail/mail-transport.js';
import { OutboxWorker } from '../src/email/services/outbox.worker.js';
import { seeder } from './utils/seed.js';
import { createTestApp } from './utils/test-app.js';

describe('Outbox gönderim anı kontrolleri (e2e)', () => {
  let context: Awaited<ReturnType<typeof createTestApp>>;

  beforeAll(async () => {
    context = await createTestApp();
  }, 60_000);

  afterAll(async () => {
    await context.close();
  });

  it('pasif şirket ve engelli adrese doğrulama gönderilmez', async () => {
    const seed = seeder(context);
    const transport: TestTransport = context.app.get(MAIL_TRANSPORT, {
      strict: false,
    });
    const active = await seed.company();
    const inactive = await seed.company();
    const blocked = 'engelli@x.com';
    await seed.sql(
      'INSERT INTO blocked_emails(company_id,email,blocked_by_id) VALUES ($1,$2,$3)',
      [active.id, blocked, active.founderId],
    );
    const enqueue = (companyId: string, type: string, email: string) =>
      seed.sql(
        `INSERT INTO email_notifications(company_id,type,recipient_email)
         VALUES ($1,$2,$3)`,
        [companyId, type, email],
      );
    await enqueue(active.id, 'TICKET_VERIFICATION', blocked);
    await enqueue(active.id, 'TICKET_VERIFICATION', 'acik@x.com');
    // Engel yalnızca yeni ticket doğrulamasını durdurur.
    const { id: ticket, email: requester } = await seed.ticket(active.id, null);
    await seed.sql(
      'INSERT INTO blocked_emails(company_id,email,blocked_by_id) VALUES ($1,$2,$3)',
      [active.id, requester, active.founderId],
    );
    await seed.sql(
      `INSERT INTO email_notifications(company_id,type,recipient_email,ticket_id)
       VALUES ($1,'TICKET_ACCESS_LINK',$2,$3)`,
      [active.id, requester, ticket],
    );
    await enqueue(inactive.id, 'EMAIL_CHANGE', 'pasif@x.com');
    await seed.sql('UPDATE companies SET is_active=false WHERE id=$1', [
      inactive.id,
    ]);

    await context.app.get(OutboxWorker, { strict: false }).processDue();

    expect(transport.sent.map((m) => m.to).sort()).toEqual(
      ['acik@x.com', requester].sort((a, b) => a.localeCompare(b)),
    );
    const failed = await seed.sql(
      `SELECT recipient_email, last_error FROM email_notifications
       WHERE status='FAILED' ORDER BY recipient_email`,
    );
    expect(
      failed.map((f: { recipient_email: string }) => f.recipient_email),
    ).toEqual([blocked, 'pasif@x.com']);
    // İptal edilen kayıt için token üretilmez.
    const tokens = await seed.sql(
      `SELECT 1 FROM email_verifications WHERE email='pasif@x.com'`,
    );
    expect(tokens).toEqual([]);
  });
});
