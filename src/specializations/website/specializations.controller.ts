import { Controller, Get, Param, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { Page } from '../../response/response.interceptor.js';
import { ClinicSpecializationsService } from '../services/clinic-specializations.service.js';
import {
  toWebsiteSpecialization,
  toWebsiteSpecializationPage,
  WebsiteClinicDto,
  WebsiteSpecializationListDto,
} from './specializations.dto.js';

@Controller('website/specializations')
export class WebsiteSpecializationsController {
  constructor(private readonly own: ClinicSpecializationsService) {}

  @Get()
  @Public()
  async list(
    @Query() query: WebsiteSpecializationListDto,
    @ReqLang() lang: Lang,
  ) {
    const [items, total] = await this.own.listVisible(query.clinicId, query);
    return new Page(
      items.map((item) => toWebsiteSpecialization(item, lang)),
      total,
      query,
    );
  }

  /** With its doctors and their weekly times. Free appointments come with the appointments module. */
  @Get(':slug')
  @Public()
  async get(
    @Param('slug') slug: string,
    @Query() { clinicId }: WebsiteClinicDto,
    @ReqLang() lang: Lang,
  ) {
    return toWebsiteSpecializationPage(
      await this.own.getPage(clinicId, slug),
      lang,
    );
  }
}
