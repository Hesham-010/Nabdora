import {
  Body,
  Controller,
  Delete,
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
import { ClinicSpecializationsService } from '../services/clinic-specializations.service.js';
import { DoctorScheduleService } from '../services/doctor-schedule.service.js';
import { SpecializationsService } from '../services/specializations.service.js';
import {
  AddClinicSpecializationDto,
  AddDoctorDto,
  AddTimeDto,
  AvailableSpecializationsDto,
  ClinicSpecializationListDto,
  SpecializationDoctorListDto,
  TimeListDto,
  toClinicSpecializationResponse,
  toDoctorResponse,
  toSpecializationResponse,
  toTimeResponse,
  UpdateClinicSpecializationDto,
  UpdateTimeDto,
} from './specializations.dto.js';

/** `:id` is the id of the clinic's own specialization, not of the one in the general list. */
@Controller('dashboard/specializations')
export class SpecializationsController {
  constructor(
    private readonly specializations: SpecializationsService,
    private readonly own: ClinicSpecializationsService,
    private readonly schedule: DoctorScheduleService,
  ) {}

  /** What the clinic can still add. */
  @Get('available')
  @RequirePermission('specializations.view')
  async available(
    @CurrentUser() user: AuthUser,
    @Query() query: AvailableSpecializationsDto,
  ) {
    const [items, total] = await this.specializations.listAvailable(
      user,
      query.clinicId,
      query,
    );
    return new Page(items.map(toSpecializationResponse), total, query);
  }

  @Get()
  @RequirePermission('specializations.view')
  async list(
    @CurrentUser() user: AuthUser,
    @Query() query: ClinicSpecializationListDto,
  ) {
    const [items, total] = await this.own.list(user, query);
    return new Page(items.map(toClinicSpecializationResponse), total, query);
  }

  @Post()
  @RequirePermission('specializations.update')
  async add(
    @CurrentUser() user: AuthUser,
    @Body() dto: AddClinicSpecializationDto,
  ) {
    return toClinicSpecializationResponse(await this.own.add(user, dto));
  }

  @Patch(':id')
  @RequirePermission('specializations.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateClinicSpecializationDto,
  ) {
    return toClinicSpecializationResponse(await this.own.update(user, id, dto));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('specializations.update')
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.own.remove(user, id);
  }

  @Get(':id/doctors')
  @RequirePermission('specializations.view')
  async listDoctors(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: SpecializationDoctorListDto,
  ) {
    const [items, total] = await this.own.listDoctors(user, id, query);
    return new Page(items.map(toDoctorResponse), total, query);
  }

  @Post(':id/doctors')
  @HttpCode(204)
  @RequirePermission('specializations.update')
  async addDoctor(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { userId }: AddDoctorDto,
  ) {
    await this.own.addDoctor(user, id, userId);
  }

  /** Deletes the doctor's times in this specialization too. */
  @Delete(':id/doctors/:userId')
  @HttpCode(204)
  @RequirePermission('specializations.update')
  async removeDoctor(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.own.removeDoctor(user, id, userId);
  }

  @Get(':id/times')
  @RequirePermission('doctorSchedules.view')
  async listTimes(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: TimeListDto,
  ) {
    const [items, total] = await this.schedule.listTimes(user, id, query);
    return new Page(items.map(toTimeResponse), total, query);
  }

  @Post(':id/times')
  @RequirePermission('doctorSchedules.update')
  async addTime(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddTimeDto,
  ) {
    return toTimeResponse(await this.schedule.addTime(user, id, dto));
  }

  @Patch(':id/times/:timeId')
  @RequirePermission('doctorSchedules.update')
  async updateTime(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('timeId', ParseUUIDPipe) timeId: string,
    @Body() dto: UpdateTimeDto,
  ) {
    return toTimeResponse(
      await this.schedule.updateTime(user, id, timeId, dto),
    );
  }

  @Delete(':id/times/:timeId')
  @HttpCode(204)
  @RequirePermission('doctorSchedules.update')
  async deleteTime(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('timeId', ParseUUIDPipe) timeId: string,
  ) {
    await this.schedule.deleteTime(user, id, timeId);
  }
}
