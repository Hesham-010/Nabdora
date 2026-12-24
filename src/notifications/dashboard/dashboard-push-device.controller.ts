import { Body, Controller, HttpCode, Put } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { SignedInUser } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { PushDeviceDto } from '../push-device.dto.js';
import { NotificationsService } from '../services/notifications.service.js';

@Controller('dashboard/notifications/push-device')
export class DashboardPushDeviceController {
  constructor(private readonly notifications: NotificationsService) {}

  /** Push reaches this device until it signs out. */
  @Put()
  @HttpCode(204)
  @SignedInUser()
  async register(
    @CurrentUser() user: AuthUser,
    @Body() { token }: PushDeviceDto,
  ) {
    await this.notifications.registerDevice(user, token);
  }
}
