import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { Lang } from '../../i18n/messages.js';
import { type MessageParams, translate } from '../../i18n/translate.js';
import { QueueService } from '../../rabbitmq/queue.service.js';
import {
  DeliveryError,
  NOTIFICATION_CHANNELS,
  type NotificationChannel,
  type Recipient,
} from '../channels/notification-channel.js';
import type { NotificationDelivery } from '../notification.entities.js';
import type { ChannelName, NotificationType } from '../notification-types.js';
import {
  type DeliveryFilters,
  NotificationsRepository,
} from '../notifications.repository.js';
import { PushDevicesRepository } from '../push-devices.repository.js';
import { MessageSeal } from './message-seal.js';
import { NotificationSettingsService } from './notification-settings.service.js';

export interface Notification {
  type: NotificationType;
  to: Recipient;
  /** The clinic it is about. Leave it out for a message of the account itself. */
  clinicId?: string;
  /** Fills the placeholders of the text. */
  params?: MessageParams;
  /** Shown in emails only. */
  url?: string;
  /** Not sent after this time. */
  expiresAt?: Date;
  /** Only these of the type's channels. */
  only?: ChannelName[];
}

/** What waits in the queue, encrypted. */
interface QueuedMessage {
  id: string;
  type: NotificationType;
  address: string;
  params?: MessageParams;
  url?: string;
  /** Milliseconds since 1970. */
  expiresAt?: number;
}

/** A queue per channel, so a slow mail server does not hold the SMS back. */
const queueOf = (channel: NotificationChannel) =>
  `notifications.${channel.name}`;

/** The only way to send anything to a person, by email, SMS or push. */
@Injectable()
export class NotificationsService implements OnModuleInit {
  private readonly logger = new Logger(NotificationsService.name);

  constructor(
    @Inject(NOTIFICATION_CHANNELS)
    private readonly channels: NotificationChannel[],
    private readonly settings: NotificationSettingsService,
    private readonly notifications: NotificationsRepository,
    private readonly devices: PushDevicesRepository,
    private readonly queue: QueueService,
    private readonly seal: MessageSeal,
  ) {}

  async onModuleInit(): Promise<void> {
    for (const channel of this.channels) {
      await this.queue.consume(
        queueOf(channel),
        (sealed: string, lastTry: boolean) =>
          this.deliver(channel, this.seal.open(sealed), lastTry),
      );
    }
  }

  /**
   * Sends on every channel that is on and that has an address. Call it after
   * the transaction commits. Never throws, so it cannot fail the main action:
   * false means that nothing was sent or queued.
   */
  async send(notification: Notification): Promise<boolean> {
    const accepted = await Promise.all(
      this.channels.map(async (channel) => {
        try {
          return await this.sendOn(channel, notification);
        } catch (error) {
          this.logger.error(
            `Could not send ${notification.type} by ${channel.name}`,
            error instanceof Error ? error.stack : undefined,
          );
          return false;
        }
      }),
    );
    return accepted.includes(true);
  }

  listDeliveries(
    filters: DeliveryFilters,
    query: ListQueryDto,
  ): Promise<[NotificationDelivery[], number]> {
    return this.notifications.listDeliveries(filters, query);
  }

  /** The app calls it at every start: Firebase replaces tokens. */
  registerDevice(
    { id, sessionId }: { id: string; sessionId: string },
    token: string,
  ): Promise<void> {
    return this.devices.save({ accountId: id, sessionId, token });
  }

  private async sendOn(
    channel: NotificationChannel,
    { type, to, clinicId, params, url, expiresAt, only }: Notification,
  ): Promise<boolean> {
    const { name, provider } = channel;
    if (only && !only.includes(name)) return false;
    if (!provider || !(await this.settings.isOn(type, name))) return false;

    const sent = await Promise.allSettled(
      (await channel.addressesOf(to)).map(async (address) => {
        const id = await this.notifications.insertDelivery({
          clinicId: clinicId ?? null,
          accountId: to.accountId ?? null,
          type,
          channel: name,
        });
        await this.enqueue(channel, {
          id,
          type,
          address,
          params,
          url,
          expiresAt: expiresAt?.getTime(),
        });
      }),
    );
    const failure = sent.find((result) => result.status === 'rejected');
    // One device that failed does not hide the others that did not.
    if (failure) this.logger.error((failure.reason as Error).stack);
    return sent.some((result) => result.status === 'fulfilled');
  }

  /** Sends directly when RabbitMQ is down, so the person still gets the message. */
  private async enqueue(
    channel: NotificationChannel,
    message: QueuedMessage,
  ): Promise<void> {
    try {
      await this.queue.send(queueOf(channel), this.seal.seal(message));
    } catch {
      this.logger.warn(`Sending by ${channel.name} without the queue`);
      await this.deliver(channel, message, true);
    }
  }

  private async deliver(
    channel: NotificationChannel,
    { id, type, address, params, url, expiresAt }: QueuedMessage,
    lastTry: boolean,
  ): Promise<void> {
    if (expiresAt && expiresAt <= Date.now()) {
      return this.notifications.setStatus(id, 'expired');
    }
    // Checked again here: switching a channel off also stops what is waiting.
    if (!(await this.settings.isOn(type, channel.name))) {
      return this.notifications.setStatus(id, 'cancelled');
    }
    const claimed = await this.notifications.claim(id, [
      'queued',
      'retrying',
      // It may have gone out already.
      ...(channel.repeatable ? (['sending', 'failed'] as const) : []),
    ]);
    if (!claimed) return;

    const text = (lang: Lang) => ({
      title: translate(lang, `notification.${type}.title`, params),
      body: translate(lang, `notification.${type}.body`, params),
    });
    try {
      await channel.send(address, {
        text: { ar: text('ar'), en: text('en') },
        url,
      });
    } catch (error) {
      const { code, permanent } =
        error instanceof DeliveryError
          ? error
          : { code: 'unknown', permanent: !channel.repeatable };
      await this.notifications.setStatus(
        id,
        permanent || lastTry ? 'failed' : 'retrying',
        code,
      );
      // Not the error itself: it may hold the address.
      const message = `Notification ${id} was not sent by ${channel.name}, code ${code}`;
      if (!permanent) throw new Error(message);
      this.logger.error(message);
      return;
    }
    await this.notifications.setStatus(id, 'sent');
  }
}
