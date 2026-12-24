import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermission } from '../../auth/access.decorators.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import { Page } from '../../response/response.interceptor.js';
import { toUserResponse } from '../../users/dashboard/users.dto.js';
import { PlatformService } from '../services/platform.service.js';
import { CreateClinicDto, toClinicResponse } from './platform-clinics.dto.js';

/** The super admin's screens. */
@Controller('dashboard/platform/clinics')
export class PlatformClinicsController {
  constructor(
    private readonly platform: PlatformService,
    private readonly clinics: ClinicsService,
  ) {}

  @Get()
  @RequirePermission('platform.viewClinics')
  async list(@Query() query: ListQueryDto) {
    const [items, total] = await this.clinics.listMain(query);
    return new Page(items.map(toClinicResponse), total, query);
  }

  /** Creates the clinic, its roles and its owner. `temporaryPassword` is shown this once. */
  @Post()
  @RequirePermission('platform.createClinic')
  async create(@Body() dto: CreateClinicDto) {
    const { clinic, owner, temporaryPassword } =
      await this.platform.createClinic(dto);
    return {
      ...toClinicResponse(clinic),
      owner: { ...toUserResponse(owner), temporaryPassword },
    };
  }

  /** Every account of the clinic and its branches stops at once. Nothing is deleted. */
  @Post(':id/disable')
  @HttpCode(204)
  @RequirePermission('platform.disableClinic')
  async disable(@Param('id', ParseUUIDPipe) id: string) {
    await this.clinics.disable(id);
  }

  @Post(':id/enable')
  @HttpCode(204)
  @RequirePermission('platform.disableClinic')
  async enable(@Param('id', ParseUUIDPipe) id: string) {
    await this.clinics.enable(id);
  }
}
