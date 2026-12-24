import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { html, Mailer, MailError } from '@nestjs/mail';
import { AppConfig } from '../../config/app-config.js';
import { translate } from '../../i18n/translate.js';
import { QueueService } from '../../rabbitmq/queue.service.js';

interface LinkEmail {
  kind: 'verify' | 'reset';
  to: string;
  url: string;
  /** Milliseconds since 1970. */
  expiresAt: number;
}

const QUEUE = 'link-emails';

/** Both languages in one email: the language of the reader is not known here. */
const compose = ({ kind, to, url }: LinkEmail) => ({
  to,
  subject: `${translate('ar', `email.${kind}.subject`)} | ${translate('en', `email.${kind}.subject`)}`,
  html: html`<div dir="rtl">
      <p>${translate('ar', `email.${kind}.body`)}</p>
    </div>
    <p><a href="${url}">${url}</a></p>
    <div dir="ltr"><p>${translate('en', `email.${kind}.body`)}</p></div>`,
});

/**
 * Sends the emails that hold a sign-in link, through the queue. The link opens
 * the account, so the message is encrypted: RabbitMQ never holds a usable one.
 */
@Injectable()
export class LinkEmails implements OnModuleInit {
  private readonly logger = new Logger(LinkEmails.name);
  private readonly key: Buffer;

  constructor(
    private readonly queue: QueueService,
    private readonly mailer: Mailer,
    config: AppConfig,
  ) {
    this.key = createHmac('sha256', config.JWT_SECRET)
      .update('nabdora link-emails v1')
      .digest();
  }

  onModuleInit(): Promise<void> {
    return this.queue.consume(QUEUE, (sealed: string) =>
      this.deliver(this.open(sealed)),
    );
  }

  /** Sends directly when RabbitMQ is down, so the patient still gets the email. */
  async send(email: LinkEmail): Promise<void> {
    try {
      await this.queue.send(QUEUE, this.seal(email));
    } catch {
      this.logger.warn('Sending an email without the queue');
      await this.deliver(email);
    }
  }

  private async deliver(email: LinkEmail): Promise<void> {
    if (email.expiresAt <= Date.now()) return;
    try {
      await this.mailer.send(compose(email));
    } catch (error) {
      // The mail server's own message may hold the address: keep it out of the log.
      const code = error instanceof MailError ? error.code : undefined;
      const message = `The mail server did not take an email, code ${code ?? 'unknown'}`;
      if (error instanceof MailError && error.permanent) {
        // Such as an address that does not exist: trying again cannot help.
        this.logger.error(message);
        return;
      }
      throw new Error(message);
    }
  }

  private seal(email: LinkEmail): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = [cipher.update(JSON.stringify(email)), cipher.final()];
    return Buffer.concat([iv, cipher.getAuthTag(), ...body]).toString('base64');
  }

  /** Throws when the message was changed, or sealed with another `JWT_SECRET`. */
  private open(sealed: string): LinkEmail {
    const bytes = Buffer.from(sealed, 'base64');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      bytes.subarray(0, 12),
      { authTagLength: 16 },
    ).setAuthTag(bytes.subarray(12, 28));
    const body = [decipher.update(bytes.subarray(28)), decipher.final()];
    return JSON.parse(Buffer.concat(body).toString()) as LinkEmail;
  }
}
