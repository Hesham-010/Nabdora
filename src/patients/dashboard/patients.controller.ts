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
import { LimitLookups } from '../../auth/limit-attempts.js';
import type { AuthUser } from '../../auth/principals.js';
import { Page } from '../../response/response.interceptor.js';
import { PatientActivityService } from '../services/patient-activity.service.js';
import { PatientDoctorsService } from '../services/patient-doctors.service.js';
import { PatientLinksService } from '../services/patient-links.service.js';
import { PatientMergeService } from '../services/patient-merge.service.js';
import { PatientTransferService } from '../services/patient-transfer.service.js';
import { PatientsService } from '../services/patients.service.js';
import {
  ActivityListDto,
  AddDoctorDto,
  CreatePatientDto,
  MergeDto,
  PatientListDto,
  toAccountResponse,
  toActivityResponse,
  toDoctorResponse,
  toPatientDetails,
  toPatientResponse,
  toTransferResponse,
  TransferDto,
  TransferLookupDto,
  UpdatePatientDto,
} from './patients.dto.js';

/** A patient the user may not see answers 404 on every route here. */
@Controller('dashboard/patients')
export class PatientsController {
  constructor(
    private readonly patients: PatientsService,
    private readonly transfers: PatientTransferService,
    private readonly doctors: PatientDoctorsService,
    private readonly merges: PatientMergeService,
    private readonly links: PatientLinksService,
    private readonly activity: PatientActivityService,
  ) {}

  @Get()
  @RequirePermission('patients.view')
  async list(@CurrentUser() user: AuthUser, @Query() query: PatientListDto) {
    const [items, total] = await this.patients.list(user, query);
    return new Page(
      items.map((row) => toPatientResponse(row, user)),
      total,
      query,
    );
  }

  @Get(':id')
  @RequirePermission('patients.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toPatientDetails(await this.patients.open(user, id), user);
  }

  @Post()
  @RequirePermission('patients.create')
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreatePatientDto) {
    return toPatientDetails(await this.patients.create(user, dto), user);
  }

  @Patch(':id')
  @RequirePermission('patients.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePatientDto,
  ) {
    return toPatientDetails(await this.patients.update(user, id, dto), user);
  }

  /** Nothing is deleted: the patient leaves the list, and can come back. */
  @Post(':id/archive')
  @HttpCode(204)
  @RequirePermission('patients.delete')
  async archive(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.patients.setArchived(user, id, true);
  }

  @Post(':id/restore')
  @HttpCode(204)
  @RequirePermission('patients.delete')
  async restore(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.patients.setArchived(user, id, false);
  }

  /** Finds a patient of any branch by the whole phone or file number. */
  @Post('transfer-lookup')
  @HttpCode(200)
  @RequirePermission('patients.transfer')
  @LimitLookups()
  async lookUp(@CurrentUser() user: AuthUser, @Body() dto: TransferLookupDto) {
    return (await this.transfers.lookUp(user, dto)).map(toTransferResponse);
  }

  /** The whole file moves at once. The old branch does not see it any more. */
  @Post(':id/transfer')
  @HttpCode(200)
  @RequirePermission('patients.transfer')
  async transfer(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { clinicId }: TransferDto,
  ) {
    return toTransferResponse(
      await this.transfers.transfer(user, id, clinicId),
    );
  }

  /** Cannot be undone. */
  @Post(':id/merge')
  @HttpCode(204)
  @RequirePermission('patients.merge')
  async merge(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { duplicateId }: MergeDto,
  ) {
    await this.merges.merge(user, id, duplicateId);
  }

  /** The current ones first, then the former ones. */
  @Get(':id/doctors')
  @RequirePermission('patients.view')
  async listDoctors(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return (await this.doctors.list(user, id)).map(toDoctorResponse);
  }

  @Post(':id/doctors')
  @HttpCode(204)
  @RequirePermission('patients.assignDoctors')
  async addDoctor(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { userId }: AddDoctorDto,
  ) {
    await this.doctors.add(user, id, userId);
  }

  /** The doctor keeps reading the file, without changing it. */
  @Post(':id/doctors/:userId/end')
  @HttpCode(204)
  @RequirePermission('patients.assignDoctors')
  async endDoctor(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.doctors.end(user, id, userId);
  }

  /** For one added by mistake: the file closes to them. */
  @Delete(':id/doctors/:userId')
  @HttpCode(204)
  @RequirePermission('patients.assignDoctors')
  async removeDoctor(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    await this.doctors.remove(user, id, userId);
  }

  /** The website accounts that see this file. */
  @Get(':id/accounts')
  @RequirePermission('patients.view')
  async listAccounts(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return (await this.links.list(user, id)).map((account) =>
      toAccountResponse(account, user),
    );
  }

  @Delete(':id/accounts/:accountId')
  @HttpCode(204)
  @RequirePermission('patients.update')
  async detachAccount(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('accountId', ParseUUIDPipe) accountId: string,
  ) {
    await this.links.detach(user, id, accountId);
  }

  @Get(':id/activity')
  @RequirePermission('patients.viewActivity')
  async listActivity(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ActivityListDto,
  ) {
    const [items, total, names] = await this.activity.list(user, id, query);
    return new Page(
      items.map((activity) => toActivityResponse(activity, names)),
      total,
      query,
    );
  }
}
