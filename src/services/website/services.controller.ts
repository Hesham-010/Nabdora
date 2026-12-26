import { Controller, Get, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { Page } from '../../response/response.interceptor.js';
import { ServicesService } from '../services/services.service.js';
import { toWebsiteService, WebsiteServiceListDto } from './services.dto.js';

@Controller('website/services')
export class WebsiteServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  @Public()
  async list(@Query() query: WebsiteServiceListDto, @ReqLang() lang: Lang) {
    const [items, total] = await this.services.listVisible(
      query.clinicId,
      query,
    );
    return new Page(
      items.map((item) => toWebsiteService(item, lang)),
      total,
      query,
    );
  }
}
