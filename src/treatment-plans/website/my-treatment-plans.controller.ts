import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { IsBoolean, IsIn, IsOptional } from 'class-validator';
import { SignedInPatient } from '../../auth/access.decorators.js';
import type { AuthPatient } from '../../auth/principals.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { Lang } from '../../i18n/messages.js';
import { localize, ReqLang } from '../../i18n/translate.js';
import { Page } from '../../response/response.interceptor.js';
import { today } from '../../time/cairo-time.js';
import {
  doneOf,
  stepStatusOf,
  toPlanMedication,
} from '../dashboard/treatment-plans.dto.js';
import { isTakenOn, timesOn } from '../doses.js';
import {
  type MyPlan,
  myPlanList,
  TreatmentPlansService,
} from '../services/treatment-plans.service.js';

class MyPlanListDto extends ListQueryDto {
  @IsOptional()
  @IsIn(sortOptions(myPlanList.sort))
  declare sort?: string;
}

class RemindersDto {
  @IsBoolean()
  isOn: boolean;
}

/** Without the internal notes, and without what the staff wrote when a part of it was closed. */
const toMyPlan = (details: MyPlan, lang: Lang) => {
  const { row: plan, mainClinic, place, doctor, specialization } = details;
  const nameOf = (one: { nameAr: string; nameEn: string | null }) =>
    localize(lang, one.nameAr, one.nameEn);
  const day = today();
  return {
    id: plan.id,
    status: details.status,
    title: plan.title,
    goal: plan.goal,
    instructions: plan.instructions,
    clinic: { id: mainClinic.id, name: nameOf(mainClinic) },
    place: { id: place.id, name: nameOf(place) },
    doctor: { id: doctor.id, name: nameOf(doctor) },
    specialization: nameOf(specialization),
    /** The medicines of today. One without times is taken as its text says. */
    today: plan.closedBy
      ? []
      : details.medications
          .filter((one) => isTakenOn(one, day))
          .map((one) => ({ medicationId: one.id, times: timesOn(one, day) })),
    medications: details.medications.map(toPlanMedication),
    steps: details.steps.map((step) => {
      const done = doneOf(step, details.work);
      return {
        id: step.id,
        status: stepStatusOf(step, done),
        phase: step.phase,
        name: nameOf(step),
        quantity: step.quantity,
        done,
        price: step.price,
        gapDays: step.gapDays,
        teeth: step.teeth,
        note: step.note,
      };
    }),
    hasReminders: details.hasReminders,
    presentedAt: plan.presentedAt,
  };
};

/** A file that is not theirs answers 404. */
@Controller('website/my-files/:id/treatment-plans')
export class MyTreatmentPlansController {
  constructor(private readonly plans: TreatmentPlansService) {}

  @Get()
  @SignedInPatient()
  async list(
    @CurrentUser() account: AuthPatient,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: MyPlanListDto,
    @ReqLang() lang: Lang,
  ) {
    const [items, total] = await this.plans.listMine(account, id, query);
    return new Page(
      items.map((item) => toMyPlan(item, lang)),
      total,
      query,
    );
  }

  /** Push only, at the time of each medicine, for this account. */
  @Put(':planId/reminders')
  @HttpCode(204)
  @SignedInPatient()
  async setReminders(
    @CurrentUser() account: AuthPatient,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('planId', ParseUUIDPipe) planId: string,
    @Body() { isOn }: RemindersDto,
  ) {
    await this.plans.setReminders(account, id, planId, isOn);
  }
}
