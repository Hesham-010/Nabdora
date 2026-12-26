import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { UploadImage } from '../../files/upload-image.decorator.js';
import { Page } from '../../response/response.interceptor.js';
import { SpecializationsService } from '../../specializations/services/specializations.service.js';
import {
  CreateSpecializationDto,
  SpecializationListDto,
  toPlatformSpecializationResponse,
  UpdateSpecializationDto,
} from './platform-specializations.dto.js';

/** The super admin's list of specializations, which clinics choose from. */
@Controller('dashboard/platform/specializations')
export class PlatformSpecializationsController {
  constructor(private readonly specializations: SpecializationsService) {}

  @Get()
  @RequirePermission('platform.viewSpecializations')
  async list(@Query() query: SpecializationListDto) {
    const [items, total] = await this.specializations.list(query);
    return new Page(items.map(toPlatformSpecializationResponse), total, query);
  }

  @Get(':id')
  @RequirePermission('platform.viewSpecializations')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    return toPlatformSpecializationResponse(await this.specializations.get(id));
  }

  @Post()
  @RequirePermission('platform.updateSpecializations')
  async create(@Body() dto: CreateSpecializationDto) {
    return toPlatformSpecializationResponse(
      await this.specializations.create(dto),
    );
  }

  @Patch(':id')
  @RequirePermission('platform.updateSpecializations')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSpecializationDto,
  ) {
    return toPlatformSpecializationResponse(
      await this.specializations.update(id, dto),
    );
  }

  /** Clinics that have it keep it. No other clinic can add it. */
  @Post(':id/disable')
  @HttpCode(204)
  @RequirePermission('platform.updateSpecializations')
  async disable(@Param('id', ParseUUIDPipe) id: string) {
    await this.specializations.disable(id);
  }

  @Post(':id/enable')
  @HttpCode(204)
  @RequirePermission('platform.updateSpecializations')
  async enable(@Param('id', ParseUUIDPipe) id: string) {
    await this.specializations.enable(id);
  }

  /** Only while no clinic has it. */
  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('platform.updateSpecializations')
  async delete(@Param('id', ParseUUIDPipe) id: string) {
    await this.specializations.delete(id);
  }

  @Put(':id/icon')
  @RequirePermission('platform.updateSpecializations')
  @UploadImage('specializationIcon')
  setIcon(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.specializations.setImage(user, id, 'icon', file?.buffer);
  }

  @Delete(':id/icon')
  @HttpCode(204)
  @RequirePermission('platform.updateSpecializations')
  async removeIcon(@Param('id', ParseUUIDPipe) id: string) {
    await this.specializations.removeImage(id, 'icon');
  }

  @Put(':id/image')
  @RequirePermission('platform.updateSpecializations')
  @UploadImage('specializationImage')
  setImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.specializations.setImage(user, id, 'image', file?.buffer);
  }

  @Delete(':id/image')
  @HttpCode(204)
  @RequirePermission('platform.updateSpecializations')
  async removeImage(@Param('id', ParseUUIDPipe) id: string) {
    await this.specializations.removeImage(id, 'image');
  }
}
