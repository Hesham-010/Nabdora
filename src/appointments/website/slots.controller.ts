import { Controller, Get, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { today } from '../../time/cairo-time.js';
import { MyAppointmentsService } from '../services/my-appointments.service.js';
import { toWebsiteSlots, WebsiteSlotQueryDto } from './my-appointments.dto.js';

@Controller('website/slots')
export class SlotsController {
  constructor(private readonly appointments: MyAppointmentsService) {}

  /** The free times of a specialization, for any visitor. */
  @Get()
  @Public()
  async list(
    @Query() { from = today(), ...query }: WebsiteSlotQueryDto,
    @ReqLang() lang: Lang,
  ) {
    return toWebsiteSlots(
      await this.appointments.search({ ...query, from }),
      lang,
    );
  }
}
