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
  UploadedFile,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import {
  AddFileDto,
  toFileItem,
} from '../../patients/dashboard/patient-files.dto.js';
import { UploadPatientFile } from '../../patients/upload-patient-file.decorator.js';
import { Page } from '../../response/response.interceptor.js';
import { QueueService } from '../services/queue.service.js';
import { VisitsService } from '../services/visits.service.js';
import {
  AddendumDto,
  DiagnosisVisibilityDto,
  QueueDto,
  toQueueItem,
  toVisitItem,
  toVisitResponse,
  UpdateVisitDto,
  VisitListDto,
  WalkInDto,
} from './visits.dto.js';

/** A visit the user may not see answers 404 on every route here. */
@Controller('dashboard/visits')
export class VisitsController {
  constructor(
    private readonly queue: QueueService,
    private readonly visits: VisitsService,
  ) {}

  /** Who is here today. The order is a suggestion: the doctor starts with anyone. */
  @Get('queue')
  @RequirePermission('appointments.view')
  async listQueue(@CurrentUser() user: AuthUser, @Query() query: QueueDto) {
    const [items, total] = await this.queue.list(user, query);
    return new Page(
      items.map((item) => toQueueItem(item, user)),
      total,
      query,
    );
  }

  /** A patient without an appointment. */
  @Post('walk-in')
  @RequirePermission('appointments.create')
  async walkIn(@CurrentUser() user: AuthUser, @Body() dto: WalkInDto) {
    return toQueueItem(await this.queue.walkIn(user, dto), user);
  }

  /** Left before the doctor saw them. */
  @Post(':id/leave')
  @HttpCode(204)
  @RequirePermission('appointments.update')
  async leave(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.queue.leave(user, id);
  }

  /** Of one patient, the newest first. */
  @Get()
  @RequirePermission('visits.view')
  async list(
    @CurrentUser() user: AuthUser,
    @Query() { patientId, ...query }: VisitListDto,
  ) {
    const [items, total] = await this.visits.list(user, patientId, query);
    return new Page(items.map(toVisitItem), total, query);
  }

  @Get(':id')
  @RequirePermission('visits.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toVisitResponse(await this.visits.get(user, id));
  }

  // Only the doctor of the visit, whatever anyone else's permissions are.

  @Post(':id/start')
  @HttpCode(200)
  @RequirePermission('visits.create')
  async start(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toVisitResponse(await this.visits.start(user, id));
  }

  /** The screen may call it as the doctor types. */
  @Patch(':id')
  @RequirePermission('visits.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateVisitDto,
  ) {
    return toVisitResponse(await this.visits.update(user, id, dto));
  }

  /** Closes it for ever. */
  @Post(':id/complete')
  @HttpCode(200)
  @RequirePermission('visits.update')
  async complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toVisitResponse(await this.visits.complete(user, id));
  }

  /** What was forgotten or wrong in a closed visit. */
  @Post(':id/addenda')
  @RequirePermission('visits.update')
  async addAddendum(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { body }: AddendumDto,
  ) {
    return toVisitResponse(await this.visits.addAddendum(user, id, body));
  }

  /** On the website, in a closed visit. */
  @Patch(':id/diagnosis-visibility')
  @HttpCode(204)
  @RequirePermission('visits.update')
  async setDiagnosisHidden(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { isHidden }: DiagnosisVisibilityDto,
  ) {
    await this.visits.setDiagnosisHidden(user, id, isHidden);
  }

  /** An x-ray of this visit. It is then with the patient's files. */
  @Post(':id/files')
  @RequirePermission('patientFiles.create')
  @UploadPatientFile()
  async addFile(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddFileDto,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return toFileItem(await this.visits.addFile(user, id, dto, file?.buffer));
  }
}
