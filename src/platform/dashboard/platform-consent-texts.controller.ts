import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { ConsentTextsService } from '../../patients/services/consent-texts.service.js';
import { Page } from '../../response/response.interceptor.js';
import {
  AddConsentTextDto,
  ConsentTextListDto,
  toConsentTextResponse,
} from './platform-consent-texts.dto.js';

/** What patients of every clinic sign. Nothing changes or deletes a version: patients signed it. */
@Controller('dashboard/platform/consent-texts')
export class PlatformConsentTextsController {
  constructor(private readonly texts: ConsentTextsService) {}

  @Get()
  @RequirePermission('platform.updateConsentTexts')
  async list(@Query() query: ConsentTextListDto) {
    const [items, total] = await this.texts.list(query);
    return new Page(items.map(toConsentTextResponse), total, query);
  }

  /** It becomes the current one at once. */
  @Post()
  @RequirePermission('platform.updateConsentTexts')
  async add(@CurrentUser() user: AuthUser, @Body() dto: AddConsentTextDto) {
    return toConsentTextResponse(await this.texts.add(user, dto));
  }
}
