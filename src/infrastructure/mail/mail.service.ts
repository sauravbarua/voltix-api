import { Inject, Injectable, type OnModuleDestroy, type Provider } from '@nestjs/common';
import { createTransport } from 'nodemailer';
import { AppConfig } from '../../config/app.config';
import type { RenderedEmail } from './email-job';

/** The part of a Nodemailer transport the worker uses. Tests replace it with a fake. */
export interface MailTransport {
  sendMail(message: {
    from: string;
    to: string;
    subject: string;
    html: string;
    text: string;
    attachments?: { filename: string; content: Buffer; contentType: string }[];
  }): Promise<unknown>;
  close(): void;
}

export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');

export const mailTransportProvider: Provider = {
  provide: MAIL_TRANSPORT,
  inject: [AppConfig],
  useFactory: (config: AppConfig): MailTransport =>
    createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      // MailHog (local) has no authentication; production always has credentials.
      auth:
        config.smtpUser && config.smtpPass
          ? { user: config.smtpUser, pass: config.smtpPass }
          : undefined,
      // A hung SMTP server must fail the job so that it is retried, not block the worker.
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    }),
};

@Injectable()
export class MailService implements OnModuleDestroy {
  constructor(
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport,
    private readonly config: AppConfig,
  ) {}

  async send(email: RenderedEmail): Promise<void> {
    await this.transport.sendMail({ from: this.config.mailFrom, ...email });
  }

  onModuleDestroy(): void {
    this.transport.close();
  }
}
