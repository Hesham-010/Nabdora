import { Controller, Get, Param } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { ClinicImagesService } from '../services/clinic-images.service.js';
import { ClinicsService } from '../services/clinics.service.js';
import { toClinicPage } from './clinics.dto.js';

@Controller('website/clinics')
export class WebsiteClinicsController {
  constructor(
    private readonly clinics: ClinicsService,
    private readonly images: ClinicImagesService,
  ) {}

  /** Its specializations and services come from their own routes, by its `id`. */
  @Get(':slug')
  @Public()
  async get(@Param('slug') slug: string, @ReqLang() lang: Lang) {
    const { clinic, branches } = await this.clinics.getPage(slug);
    const [logo, images] = await Promise.all([
      this.clinics.logoOf(clinic),
      this.images.imagesOf([clinic, ...branches].map(({ id }) => id)),
    ]);
    return toClinicPage(clinic, branches, logo, images, lang);
  }
}
