import { Logger } from '@nestjs/common';
import { Resend } from 'resend';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailTransport {
  /** Aynı anahtarla yinelenen gönderimi sağlayıcı bir kez teslim eder. */
  send(message: MailMessage, idempotencyKey?: string): Promise<void>;
}

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

export class ResendTransport implements MailTransport {
  constructor(
    private readonly client: Pick<Resend, 'emails'>,
    private readonly from: string,
  ) {}

  async send(message: MailMessage, idempotencyKey?: string): Promise<void> {
    const payload = { from: this.from, ...message };
    const { error } = idempotencyKey
      ? await this.client.emails.send(payload, { idempotencyKey })
      : await this.client.emails.send(payload);
    if (error) throw new Error(`Resend: ${error.name}: ${error.message}`);
  }
}

/** Varsayılan: hiçbir şey gönderilmez, alıcı ve içerik loglanmaz. */
export class TestTransport implements MailTransport {
  private readonly logger = new Logger(TestTransport.name);
  readonly sent: MailMessage[] = [];

  send(message: MailMessage): Promise<void> {
    this.sent.push(message);
    if (this.sent.length > 100) this.sent.shift();
    this.logger.log('Test modu: e-posta gönderilmedi.');
    return Promise.resolve();
  }
}

export function createMailTransport(
  env: (key: string) => string | undefined,
): MailTransport {
  if (env('EMAIL_TRANSPORT') !== 'resend') return new TestTransport();
  const apiKey = env('RESEND_API_KEY');
  const from = env('EMAIL_FROM');
  if (!apiKey || !from) {
    throw new Error(
      'EMAIL_TRANSPORT=resend için RESEND_API_KEY ve EMAIL_FROM gerekir.',
    );
  }
  return new ResendTransport(new Resend(apiKey), from);
}
