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
  UploadedFile,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { UploadImage } from '../../files/upload-image.decorator.js';
import { ClinicImagesService } from '../services/clinic-images.service.js';
import { ClinicsService } from '../services/clinics.service.js';
import {
  ImageOrderDto,
  toClinicDetails,
  UpdateClinicDto,
} from './clinics.dto.js';

/** The settings of a main clinic. */
@Controller('dashboard/clinics')
export class ClinicsController {
  constructor(
    private readonly clinics: ClinicsService,
    private readonly images: ClinicImagesService,
  ) {}

  @Get(':id')
  @RequirePermission('clinic.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const clinic = await this.clinics.find(user, 'main', id);
    return toClinicDetails(clinic, await this.clinics.logoOf(clinic));
  }

  @Patch(':id')
  @RequirePermission('clinic.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateClinicDto,
  ) {
    const clinic = await this.clinics.update(user, 'main', id, dto);
    return toClinicDetails(clinic, await this.clinics.logoOf(clinic));
  }

  /** The first is the cover. */
  @Get(':id/images')
  @RequirePermission('clinic.view')
  listImages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.images.list(user, 'main', id);
  }

  @Post(':id/images')
  @RequirePermission('clinic.update')
  @UploadImage('clinicImage')
  addImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.images.add(user, 'main', id, file?.buffer);
  }

  @Put(':id/images/order')
  @RequirePermission('clinic.update')
  reorderImages(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { imageIds }: ImageOrderDto,
  ) {
    return this.images.reorder(user, 'main', id, imageIds);
  }

  @Delete(':id/images/:imageId')
  @HttpCode(204)
  @RequirePermission('clinic.update')
  async removeImage(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('imageId', ParseUUIDPipe) imageId: string,
  ) {
    await this.images.remove(user, 'main', id, imageId);
  }

  /** Replaces the logo there was. */
  @Put(':id/logo')
  @RequirePermission('clinic.update')
  @UploadImage('clinicLogo')
  setLogo(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.clinics.setLogo(user, id, file?.buffer);
  }

  @Delete(':id/logo')
  @HttpCode(204)
  @RequirePermission('clinic.update')
  async removeLogo(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.clinics.removeLogo(user, id);
  }
}
