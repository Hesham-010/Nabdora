import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { SignedInPatient } from '../../auth/access.decorators.js';
import type { AuthPatient } from '../../auth/principals.js';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { Page } from '../../response/response.interceptor.js';
import { MyAppointmentsService } from '../services/my-appointments.service.js';
import { MyVisitListDto, toMyVisit } from './my-appointments.dto.js';

/** Here and not with the visits, because each comes with its next appointment. */
@Controller('website/my-files/:id/visits')
export class MyVisitsController {
  constructor(private readonly appointments: MyAppointmentsService) {}

  /** The visits the doctor has closed. A file that is not theirs answers 404. */
  @Get()
  @SignedInPatient()
  async list(
    @CurrentUser() account: AuthPatient,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: MyVisitListDto,
    @ReqLang() lang: Lang,
  ) {
    const [items, total] = await this.appointments.listVisits(
      account,
      id,
      query,
    );
    return new Page(
      items.map((item) => toMyVisit(item, lang)),
      total,
      query,
    );
  }
}
