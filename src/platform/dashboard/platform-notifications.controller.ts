import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import { LimitEmails } from '../../auth/limit-attempts.js';
import type { AuthUser } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { NotificationSettingsService } from '../../notifications/services/notification-settings.service.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { Page } from '../../response/response.interceptor.js';
import {
  ChangeNotificationSettingDto,
  DeliveryListDto,
  TestNotificationDto,
  toDeliveryResponse,
} from './platform-notifications.dto.js';

/** The super admin's control of every notification of the system. */
@Controller('dashboard/platform/notifications')
export class PlatformNotificationsController {
  constructor(
    private readonly settings: NotificationSettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get('settings')
  @RequirePermission('platform.viewNotifications')
  getSettings() {
    return this.settings.get();
  }

  /** Switches one type on one channel, or the whole channel. Answers with every setting. */
  @Patch('settings')
  @RequirePermission('platform.updateNotifications')
  async changeSetting(@Body() dto: ChangeNotificationSettingDto) {
    await this.settings.change(dto);
    return this.settings.get();
  }

  /** Sends a real message, by push to the caller's own devices. Its result is in the deliveries. */
  @Post('test')
  @HttpCode(204)
  @RequirePermission('platform.updateNotifications')
  @LimitEmails()
  async test(
    @CurrentUser() { id: accountId }: AuthUser,
    @Body() { channel, email, phone }: TestNotificationDto,
    @ReqLang() lang: Lang,
  ) {
    const sent = await this.notifications.send({
      type: 'test',
      to: { accountId, email, phone, lang },
      only: [channel],
    });
    if (!sent) {
      throw new AppException(HttpStatus.CONFLICT, 'NOTIFICATION_NOT_SENT');
    }
  }

  @Get('deliveries')
  @RequirePermission('platform.viewNotifications')
  async deliveries(@Query() query: DeliveryListDto) {
    const { clinicId, type, channel, status } = query;
    const [items, total] = await this.notifications.listDeliveries(
      { clinicId, type, channel, status },
      query,
    );
    return new Page(items.map(toDeliveryResponse), total, query);
  }
}
