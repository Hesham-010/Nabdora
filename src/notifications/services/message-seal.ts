import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../config/app-config.js';

/**
 * Encrypts what waits in RabbitMQ: a message holds an address, and sometimes a
 * link that opens the account.
 */
@Injectable()
export class MessageSeal {
  private readonly key: Buffer;

  constructor(config: AppConfig) {
    this.key = createHmac('sha256', config.JWT_SECRET)
      .update('nabdora notifications v1')
      .digest();
  }

  seal(message: object): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = [cipher.update(JSON.stringify(message)), cipher.final()];
    return Buffer.concat([iv, cipher.getAuthTag(), ...body]).toString('base64');
  }

  /** Throws when the message was changed, or sealed with another `JWT_SECRET`. */
  open<T>(sealed: string): T {
    const bytes = Buffer.from(sealed, 'base64');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.key,
      bytes.subarray(0, 12),
      { authTagLength: 16 },
    ).setAuthTag(bytes.subarray(12, 28));
    const body = [decipher.update(bytes.subarray(28)), decipher.final()];
    return JSON.parse(Buffer.concat(body).toString()) as T;
  }
}
