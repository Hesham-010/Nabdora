import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { allTeeth } from '../chart.js';
import { DentalChartService } from '../services/dental-chart.service.js';
import { ServiceEffectsService } from '../services/service-effects.service.js';
import {
  DentalRecordsDto,
  EffectDto,
  toChart,
  toEffect,
  toHistory,
} from './dental.dto.js';

@Controller('dashboard')
export class DentalController {
  constructor(
    private readonly chart: DentalChartService,
    private readonly effects: ServiceEffectsService,
  ) {}

  /** What is true of every tooth now, and what is planned. A patient the user may not see answers 404. */
  @Get('patients/:id/dental-chart')
  @RequirePermission('dentalChart.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toChart(await this.chart.get(user, id));
  }

  @Get('patients/:id/dental-chart/teeth/:tooth')
  @RequirePermission('dentalChart.view')
  async history(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('tooth', ParseIntPipe) tooth: number,
  ) {
    if (!allTeeth.includes(tooth)) throw new BadRequestException();
    return toHistory(await this.chart.history(user, id, tooth));
  }

  /** By the doctor of a dental visit, until it is closed. */
  @Put('visits/:id/dental-records')
  @RequirePermission('dentalChart.update')
  async record(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DentalRecordsDto,
  ) {
    return toChart(await this.chart.record(user, id, dto));
  }

  /** The services without one are not in the list. */
  @Get('dental/service-effects')
  @RequirePermission('services.view')
  async listEffects(@CurrentUser() user: AuthUser) {
    return (await this.effects.list(user)).map(toEffect);
  }

  @Put('services/:id/dental-effect')
  @HttpCode(204)
  @RequirePermission('services.update')
  async setEffect(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { effect }: EffectDto,
  ) {
    await this.effects.set(user, id, effect);
  }
}
