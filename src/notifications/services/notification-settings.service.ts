import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { AppException } from '../../errors/app.exception.js';
import {
  NOTIFICATION_CHANNELS,
  type NotificationChannel,
} from '../channels/notification-channel.js';
import {
  channelDefaults,
  type ChannelName,
  type NotificationType,
  ruleOf,
  typeNames,
} from '../notification-types.js';
import { NotificationsRepository } from '../notifications.repository.js';

export interface SettingChange {
  /** Missing means the whole channel. */
  type?: NotificationType;
  channel: ChannelName;
  enabled: boolean;
}

/** The super admin's switches, for the whole system. */
@Injectable()
export class NotificationSettingsService {
  constructor(
    private readonly notifications: NotificationsRepository,
    @Inject(NOTIFICATION_CHANNELS)
    private readonly channels: NotificationChannel[],
  ) {}

  /** Whether this type goes out on this channel now. */
  async isOn(type: NotificationType, channel: ChannelName): Promise<boolean> {
    const { channels, required } = ruleOf(type);
    if (!channels.includes(channel)) return false;
    if (required) return true;
    const isEnabled = await this.switches();
    return isEnabled('*', channel) && isEnabled(type, channel);
  }

  async get() {
    const isEnabled = await this.switches();
    return {
      channels: this.channels.map(({ name, provider }) => ({
        channel: name,
        enabled: isEnabled('*', name),
        provider,
      })),
      types: typeNames.map((type) => {
        const { channels, required = false } = ruleOf(type);
        return {
          type,
          required,
          channels: channels.map((channel) => ({
            channel,
            enabled: required || isEnabled(type, channel),
          })),
        };
      }),
    };
  }

  async change({ type, channel, enabled }: SettingChange): Promise<void> {
    if (type) {
      const { channels, required } = ruleOf(type);
      if (!channels.includes(channel)) {
        throw new AppException(
          HttpStatus.BAD_REQUEST,
          'NOTIFICATION_CHANNEL_NOT_SUPPORTED',
        );
      }
      if (required) {
        throw new AppException(HttpStatus.CONFLICT, 'NOTIFICATION_REQUIRED');
      }
    } else if (
      enabled &&
      !this.channels.find(({ name }) => name === channel)?.provider
    ) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'NOTIFICATION_CHANNEL_NOT_CONFIGURED',
      );
    }
    await this.notifications.saveSetting({
      type: type ?? '*',
      channel,
      enabled,
    });
  }

  private async switches() {
    const rows = await this.notifications.findSettings();
    return (type: NotificationType | '*', channel: ChannelName): boolean =>
      rows.find((row) => row.type === type && row.channel === channel)
        ?.enabled ?? (type === '*' ? channelDefaults[channel] : true);
  }
}
