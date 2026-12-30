import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { BookingSettingsService } from '../services/booking-settings.service.js';
import { BookingSettingsDto, toSettingsResponse } from './appointments.dto.js';

/** One set of rules for a main clinic and its branches. */
@Controller('dashboard/clinics/:id/booking-settings')
export class BookingSettingsController {
  constructor(private readonly settings: BookingSettingsService) {}

  @Get()
  @RequirePermission('clinic.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toSettingsResponse(await this.settings.get(user, id));
  }

  @Patch()
  @RequirePermission('clinic.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BookingSettingsDto,
  ) {
    return toSettingsResponse(await this.settings.update(user, id, dto));
  }
}
