import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermission } from '../../auth/access.decorators.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { Page } from '../../response/response.interceptor.js';
import { toUserResponse } from '../../users/dashboard/users.dto.js';
import { PlatformService } from '../services/platform.service.js';
import {
  ClinicListDto,
  CreateClinicDto,
  toClinicResponse,
  toClinicReview,
  UpdateSlugDto,
} from './platform-clinics.dto.js';

/** The super admin's screens. */
@Controller('dashboard/platform/clinics')
export class PlatformClinicsController {
  constructor(
    private readonly platform: PlatformService,
    private readonly clinics: ClinicsService,
  ) {}

  @Get()
  @RequirePermission('platform.viewClinics')
  async list(@Query() query: ClinicListDto) {
    const [items, total] = await this.platform.listClinics(query);
    return new Page(items.map(toClinicResponse), total, query);
  }

  /** Creates the clinic, its roles and its owner. `temporaryPassword` is shown this once. */
  @Post()
  @RequirePermission('platform.createClinic')
  async create(@Body() dto: CreateClinicDto) {
    const { clinic, owner, temporaryPassword } =
      await this.platform.createClinic(dto);
    return {
      ...toClinicResponse({ clinic, branchesCount: 0 }),
      owner: { ...toUserResponse(owner), temporaryPassword },
    };
  }

  /** With its details and owners, to review it. */
  @Get(':id')
  @RequirePermission('platform.viewClinics')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return toClinicReview(await this.platform.getClinic(id));
  }

  /** The website shows it from now on. The owner gets a message. */
  @Post(':id/approve')
  @HttpCode(204)
  @RequirePermission('platform.approveClinic')
  async approve(@Param('id', ParseUUIDPipe) id: string) {
    await this.platform.approveClinic(id);
  }

  /** The old link stops working. Null removes the clinic's page. */
  @Patch(':id')
  @RequirePermission('platform.updateClinic')
  async updateSlug(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { slug }: UpdateSlugDto,
  ) {
    return toClinicResponse(await this.platform.setSlug(id, slug));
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
