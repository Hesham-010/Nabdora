import {
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  UploadedFile,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { UploadImage } from '../../files/upload-image.decorator.js';
import { ClinicsService } from '../services/clinics.service.js';

@Controller('dashboard/clinics')
export class ClinicsController {
  constructor(private readonly clinics: ClinicsService) {}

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
