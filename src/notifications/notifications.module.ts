import { Module } from '@nestjs/common';
import { LogMailTransport, MailModule, SmtpTransport } from '@nestjs/mail';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppConfig } from '../config/app-config.js';
import { EmailChannel } from './channels/email.channel.js';
import {
  NOTIFICATION_CHANNELS,
  type NotificationChannel,
} from './channels/notification-channel.js';
import { PushChannel } from './channels/push.channel.js';
import { SMS_SENDER } from './channels/sms-sender.js';
import { SmsChannel } from './channels/sms.channel.js';
import { TwilioSmsSender } from './channels/twilio-sms-sender.js';
import { DashboardPushDeviceController } from './dashboard/dashboard-push-device.controller.js';
import {
  NotificationDelivery,
  NotificationSetting,
  PushDevice,
} from './notification.entities.js';
import { NotificationsRepository } from './notifications.repository.js';
import { PushDevicesRepository } from './push-devices.repository.js';
import { MessageSeal } from './services/message-seal.js';
import { NotificationSettingsService } from './services/notification-settings.service.js';
import { NotificationsService } from './services/notifications.service.js';
import { WebsitePushDeviceController } from './website/website-push-device.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      NotificationSetting,
      NotificationDelivery,
      PushDevice,
    ]),
    MailModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        transport: config.SMTP_URL
          ? new SmtpTransport({ url: config.SMTP_URL })
          : new LogMailTransport(),
        from: config.MAIL_FROM ?? 'Nabdora <dev@localhost>',
      }),
    }),
  ],
  controllers: [DashboardPushDeviceController, WebsitePushDeviceController],
  providers: [
    NotificationsRepository,
    PushDevicesRepository,
    EmailChannel,
    SmsChannel,
    PushChannel,
    {
      provide: SMS_SENDER,
      inject: [AppConfig],
      useFactory: (config: AppConfig) => TwilioSmsSender.fromConfig(config),
    },
    {
      provide: NOTIFICATION_CHANNELS,
      inject: [EmailChannel, SmsChannel, PushChannel],
      useFactory: (...channels: NotificationChannel[]) => channels,
    },
    MessageSeal,
    NotificationSettingsService,
    NotificationsService,
  ],
  exports: [NotificationsService, NotificationSettingsService],
})
export class NotificationsModule {}
