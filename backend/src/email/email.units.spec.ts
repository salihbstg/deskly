import { VerificationPurpose } from './enums/verification-purpose.enum.js';
import {
  createMailTransport,
  redactMailError,
  ResendTransport,
  TestTransport,
} from './mail/mail-transport.js';
import {
  customerMessageEmail,
  loginEmail,
  newMessageEmail,
  ticketAccessEmail,
  ticketAssignedEmail,
  ticketUnassignedEmail,
  ticketVerificationEmail,
} from './mail/templates.js';
import { hashToken, TokenService } from './services/token.service.js';

const message = { to: 'a@b.com', subject: 's', text: 't', html: 'h' };

describe('Email birimleri', () => {
  it('token hash olarak ve amaca uygun süreyle saklanır', async () => {
    const manager = { save: vi.fn().mockResolvedValue({ id: '1' }) };
    const { raw } = await new TokenService().issue(manager as never, {
      companyId: 'c',
      email: 'a@b.com',
      purpose: VerificationPurpose.STAFF_LOGIN,
      ticketId: null,
    });
    const saved = manager.save.mock.calls[0][1];
    expect(saved.tokenHash).toBe(hashToken(raw));
    expect(JSON.stringify(saved)).not.toContain(raw);
    const ttl = saved.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(14 * 60_000);
    expect(ttl).toBeLessThanOrEqual(15 * 60_000);
  });

  it('EMAIL_TRANSPORT=resend değilse gerçek gönderim yapılmaz', () => {
    expect(createMailTransport(() => undefined)).toBeInstanceOf(TestTransport);
    expect(
      createMailTransport((k) => (k === 'RESEND_API_KEY' ? 'k' : undefined)),
    ).toBeInstanceOf(TestTransport);
  });

  it('resend modu anahtar ve gönderici ister', () => {
    expect(() =>
      createMailTransport((k) =>
        k === 'EMAIL_TRANSPORT' ? 'resend' : undefined,
      ),
    ).toThrow(/EMAIL_FROM/);
  });

  it('Resend hatasını exception yapar', async () => {
    const send = vi.fn().mockResolvedValue({ error: null });
    const transport = new ResendTransport({ emails: { send } } as never, 'f');
    await transport.send(message);
    expect(send).toHaveBeenCalledWith({ from: 'f', ...message });
    await transport.send(message, 'k1');
    expect(send).toHaveBeenLastCalledWith(
      { from: 'f', ...message },
      { idempotencyKey: 'k1' },
    );
    send.mockResolvedValue({ error: { name: 'x', message: 'y' } });
    await expect(transport.send(message)).rejects.toThrow('Resend: x: y');
  });

  it('giriş bağlantısı tokenı URL fragment içinde taşır', () => {
    const mail = loginEmail('a@b.com', 'https://app', 'staff', 'TOKEN');
    expect(mail.text).toContain(
      'https://app/auth/verify#type=staff&token=TOKEN',
    );
  });

  it('talep açma bağlantısı şirket bağlamını ve tokenı fragment içinde taşır', () => {
    const mail = ticketVerificationEmail(
      'a@b.com',
      'https://app',
      'TOKEN',
      'c',
    );
    const link = 'https://app/tickets/new#companyId=c&token=TOKEN';
    expect(mail.text).toContain(link);
    expect(mail.html).toContain(`href="${link}"`);
  });

  it('talep sahibi bildirimi hedefe göre token içermeyen bağlantı taşır', () => {
    const text = (target?: Parameters<typeof newMessageEmail>[2]) =>
      newMessageEmail('a@b.com', 'https://app', target).text;
    const base = 'Destek talebinize yeni bir mesaj eklendi.';
    expect(text({ account: 'customer', companyId: 'c', ticketId: 't' })).toBe(
      `${base}\nTalebi görüntüle: https://app/c/c/tickets/t`,
    );
    expect(text({ account: 'guest', companyId: 'c', ticketId: 't' })).toBe(
      `${base}\nTalebi görüntüle: https://app/c/c/guest/tickets/t`,
    );
    expect(text()).toBe(base);
  });

  it('erişim bağlantısı token yanında ticket kimliğini taşır', () => {
    const mail = ticketAccessEmail('a@b.com', 'https://app', 'TOKEN', 't');
    const link = 'https://app/ticket-access#token=TOKEN&ticket=t';
    expect(mail.text).toContain(link);
    expect(mail.html).toContain(`href="${link}"`);
  });

  it.each([ticketAssignedEmail, ticketUnassignedEmail, customerMessageEmail])(
    'personel bildirimi token içermeyen ticket bağlantısı taşır (%#)',
    (template) => {
      const mail = template('a@b.com', 'https://app', {
        companyId: 'c',
        ticketId: 't',
      });
      const link = 'https://app/c/c/staff/tickets/t';
      expect(mail.text).toContain(`Talebi görüntüle: ${link}`);
      expect(mail.html).toContain(`href="${link}"`);
      expect(mail.text + mail.html).not.toContain('token');
    },
  );
});

describe('redactMailError', () => {
  it('anahtar, token ve adresi siler, nedeni korur', () => {
    const out = redactMailError(
      'Resend: validation_error: kisi@ornek.com re_abcdefgh12345 SIR reddedildi',
      'SIR',
    );
    expect(out).toBe(
      'Resend: validation_error: [adres] [anahtar] [token] reddedildi',
    );
  });
});
