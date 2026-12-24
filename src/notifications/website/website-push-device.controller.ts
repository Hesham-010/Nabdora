import { Body, Controller, HttpCode, Put } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { SignedInPatient } from '../../auth/access.decorators.js';
import type { AuthPatient } from '../../auth/principals.js';
import { PushDeviceDto } from '../push-device.dto.js';
import { NotificationsService } from '../services/notifications.service.js';

@Controller('website/notifications/push-device')
export class WebsitePushDeviceController {
  constructor(private readonly notifications: NotificationsService) {}

  /** Push reaches this device until it signs out. */
  @Put()
  @HttpCode(204)
  @SignedInPatient()
  async register(
    @CurrentUser() patient: AuthPatient,
    @Body() { token }: PushDeviceDto,
  ) {
    await this.notifications.registerDevice(patient, token);
  }
}
