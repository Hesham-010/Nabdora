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
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { Page } from '../../response/response.interceptor.js';
import { today } from '../../time/cairo-time.js';
import { AppointmentConflictsService } from '../services/appointment-conflicts.service.js';
import { AppointmentsService } from '../services/appointments.service.js';
import {
  AppointmentListDto,
  CancelAppointmentDto,
  CancelManyDto,
  ConflictListDto,
  CreateAppointmentDto,
  DashboardSlotQueryDto,
  toAppointmentResponse,
  SamePersonDto,
  toConflictResponse,
  toSamePersonResponse,
  toSlotsResponse,
  UpdateAppointmentDto,
} from './appointments.dto.js';

/** An appointment the user may not see answers 404 on every route here. */
@Controller('dashboard/appointments')
export class AppointmentsController {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly conflicts: AppointmentConflictsService,
  ) {}

  @Get()
  @RequirePermission('appointments.view')
  async list(
    @CurrentUser() user: AuthUser,
    @Query() query: AppointmentListDto,
  ) {
    const [items, total] = await this.appointments.list(user, query);
    return new Page(
      items.map((item) => toAppointmentResponse(item, user)),
      total,
      query,
    );
  }

  /** The free times, to choose one from. */
  @Get('slots')
  @RequirePermission('appointments.create')
  async slots(
    @CurrentUser() user: AuthUser,
    @Query() { from = today(), ...query }: DashboardSlotQueryDto,
  ) {
    return toSlotsResponse(
      await this.appointments.search(user, { ...query, from }),
    );
  }

  /** The coming ones that need someone: a day off, a doctor who left, a patient who moved. */
  @Get('conflicts')
  @RequirePermission('appointments.view')
  async listConflicts(
    @CurrentUser() user: AuthUser,
    @Query() query: ConflictListDto,
  ) {
    const [items, total] = await this.conflicts.list(user, query);
    return new Page(
      items.map((item) => toConflictResponse(item, user)),
      total,
      query,
    );
  }

  /** How often a patient did not come or cancelled, for whoever is booking. */
  @Get('missed/:patientId')
  @RequirePermission('appointments.create')
  missed(
    @CurrentUser() user: AuthUser,
    @Param('patientId', ParseUUIDPipe) patientId: string,
  ) {
    return this.appointments.missedBy(user, patientId);
  }

  @Get(':id')
  @RequirePermission('appointments.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toAppointmentResponse(await this.appointments.get(user, id), user);
  }

  @Post()
  @RequirePermission('appointments.create')
  async book(@CurrentUser() user: AuthUser, @Body() dto: CreateAppointmentDto) {
    return toAppointmentResponse(await this.appointments.book(user, dto), user);
  }

  @Patch(':id')
  @RequirePermission('appointments.update')
  async change(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAppointmentDto,
  ) {
    return toAppointmentResponse(
      await this.appointments.change(user, id, dto),
      user,
    );
  }

  /** For a day off: up to 100 at once. The ones that changed meanwhile come back in `skipped`. */
  @Post('cancel')
  @HttpCode(200)
  @RequirePermission('appointments.cancel')
  cancelMany(
    @CurrentUser() user: AuthUser,
    @Body() { ids, ...cancellation }: CancelManyDto,
  ) {
    return this.appointments.cancelMany(user, ids, cancellation);
  }

  @Post(':id/cancel')
  @HttpCode(204)
  @RequirePermission('appointments.cancel')
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelAppointmentDto,
  ) {
    await this.appointments.cancel(user, id, dto);
  }

  @Post(':id/no-show')
  @HttpCode(204)
  @RequirePermission('appointments.update')
  async markNoShow(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.appointments.markNoShow(user, id);
  }

  /** They join the queue, in `dashboard/visits/queue`. On the day of the appointment only. */
  @Post(':id/arrive')
  @HttpCode(200)
  @RequirePermission('appointments.update')
  async arrive(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return { visitId: await this.appointments.arrive(user, id) };
  }

  /** Old files with the same name and phone as a new one from the website, once the patient arrived. */
  @Get(':id/same-person')
  @RequirePermission('appointments.update')
  async samePerson(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return (await this.appointments.samePerson(user, id)).map(
      toSamePersonResponse,
    );
  }

  /** Moves the new file into the old one. It cannot be undone. */
  @Post(':id/same-person')
  @HttpCode(204)
  @RequirePermission('appointments.update')
  async confirmSamePerson(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { patientId }: SamePersonDto,
  ) {
    await this.appointments.confirmSamePerson(user, id, patientId);
  }

  /** For a mistake, on the same day: marked as arrived or as a no-show. */
  @Post(':id/reopen')
  @HttpCode(204)
  @RequirePermission('appointments.update')
  async reopen(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.appointments.reopen(user, id);
  }
}
