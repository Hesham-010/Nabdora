import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsOptional,
  IsPhoneNumber,
  IsUUID,
  ValidateIf,
} from 'class-validator';
import { ToEmail, ToPhone } from '../../auth/contact.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import {
  type DeliveryStatus,
  deliveryStatuses,
  type NotificationDelivery,
} from '../../notifications/notification.entities.js';
import {
  channelNames,
  type ChannelName,
  type NotificationType,
  typeNames,
} from '../../notifications/notification-types.js';

export class ChangeNotificationSettingDto {
  /** Leave it out to switch the whole channel. */
  @IsOptional()
  @IsIn(typeNames)
  type?: NotificationType;

  @IsIn(channelNames)
  channel: ChannelName;

  @IsBoolean()
  enabled: boolean;
}

export class TestNotificationDto {
  @IsIn(channelNames)
  channel: ChannelName;

  @ValidateIf((dto: TestNotificationDto) => dto.channel === 'email')
  @ToEmail()
  @IsEmail()
  email?: string;

  @ValidateIf((dto: TestNotificationDto) => dto.channel === 'sms')
  @ToPhone()
  @IsPhoneNumber()
  phone?: string;
}

export class DeliveryListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsIn(typeNames)
  type?: NotificationType;

  @IsOptional()
  @IsIn(channelNames)
  channel?: ChannelName;

  @IsOptional()
  @IsIn(deliveryStatuses)
  status?: DeliveryStatus;
}

export const toDeliveryResponse = (delivery: NotificationDelivery) => ({
  id: delivery.id,
  clinicId: delivery.clinicId,
  accountId: delivery.accountId,
  type: delivery.type,
  channel: delivery.channel,
  status: delivery.status,
  attempts: delivery.attempts,
  errorCode: delivery.errorCode,
  createdAt: delivery.createdAt,
  sentAt: delivery.sentAt,
});
