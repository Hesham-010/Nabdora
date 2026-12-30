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
import { CurrentUser } from '@nestjs/authentication';
import { SignedInPatient } from '../../auth/access.decorators.js';
import { LimitBookings } from '../../auth/limit-attempts.js';
import type { AuthPatient } from '../../auth/principals.js';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { Page } from '../../response/response.interceptor.js';
import { MyAppointmentsService } from '../services/my-appointments.service.js';
import {
  BookDto,
  ChangeMyAppointmentDto,
  MyAppointmentListDto,
  toMyAppointment,
} from './my-appointments.dto.js';

/** The appointments of the files linked to the account. Any other answers 404. */
@Controller('website/my-appointments')
export class MyAppointmentsController {
  constructor(private readonly appointments: MyAppointmentsService) {}

  @Get()
  @SignedInPatient()
  async list(
    @CurrentUser() account: AuthPatient,
    @Query() query: MyAppointmentListDto,
    @ReqLang() lang: Lang,
  ) {
    const [items, total] = await this.appointments.list(account, query);
    return new Page(
      items.map((item) => toMyAppointment(item, lang)),
      total,
      query,
    );
  }

  @Post()
  @SignedInPatient()
  @LimitBookings()
  async book(
    @CurrentUser() account: AuthPatient,
    @Body() { patientId, person, ...dto }: BookDto,
    @ReqLang() lang: Lang,
  ) {
    return toMyAppointment(
      await this.appointments.book(account, {
        ...dto,
        person: patientId ? { id: patientId } : person!,
      }),
      lang,
    );
  }

  @Patch(':id')
  @SignedInPatient()
  @LimitBookings()
  async change(
    @CurrentUser() account: AuthPatient,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeMyAppointmentDto,
    @ReqLang() lang: Lang,
  ) {
    return toMyAppointment(
      await this.appointments.change(account, id, dto),
      lang,
    );
  }

  @Post(':id/cancel')
  @HttpCode(204)
  @SignedInPatient()
  async cancel(
    @CurrentUser() account: AuthPatient,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.appointments.cancel(account, id);
  }
}
