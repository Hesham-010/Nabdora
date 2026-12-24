import { Inject, Injectable } from '@nestjs/common';
import {
  type Content,
  type NotificationChannel,
  type Recipient,
} from './notification-channel.js';
import { SMS_SENDER, type SmsSender } from './sms-sender.js';

@Injectable()
export class SmsChannel implements NotificationChannel {
  readonly name = 'sms';
  readonly provider: string | null;
  readonly repeatable = false;

  constructor(@Inject(SMS_SENDER) private readonly sender: SmsSender | null) {
    this.provider = sender?.name ?? null;
  }

  addressesOf({ phone }: Recipient): string[] {
    return phone ? [phone] : [];
  }

  async send(phone: string, { body }: Content): Promise<void> {
    await this.sender!.send(phone, body);
  }
}
