import { Injectable } from '@nestjs/common';
import { html, Mailer, MailError } from '@nestjs/mail';
import { AppConfig } from '../../config/app-config.js';
import {
  type Content,
  DeliveryError,
  type NotificationChannel,
  type Recipient,
  titleOf,
} from './notification-channel.js';

const compose = (to: string, { text, url }: Content) => ({
  to,
  subject: titleOf(text),
  html: html`<div dir="rtl"><p>${text.ar.body}</p></div>
    ${url ? html`<p><a href="${url}">${url}</a></p>` : ''}
    <div dir="ltr"><p>${text.en.body}</p></div>`,
});

@Injectable()
export class EmailChannel implements NotificationChannel {
  readonly name = 'email';
  readonly provider: string;
  readonly repeatable = true;

  constructor(
    private readonly mailer: Mailer,
    config: AppConfig,
  ) {
    this.provider = config.SMTP_URL ? 'smtp' : 'log';
  }

  addressesOf({ email }: Recipient): string[] {
    return email ? [email] : [];
  }

  async send(address: string, content: Content): Promise<void> {
    try {
      await this.mailer.send(compose(address, content));
    } catch (error) {
      // The mail server's own message may hold the address: keep only its code.
      const { code, permanent } =
        error instanceof MailError ? error : { permanent: false };
      throw new DeliveryError(String(code ?? 'unknown'), permanent);
    }
  }
}
