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
import { TreatmentPlansService } from '../services/treatment-plans.service.js';
import {
  AcceptDto,
  AddMedicationsDto,
  AddStepsDto,
  CancelStepDto,
  CreatePlanDto,
  PlanDoctorDto,
  PlanListDto,
  PlanReasonDto,
  RejectDto,
  StalledListDto,
  toPlanItem,
  toPlanResponse,
  UpdatePlanDto,
  UpdateStepDto,
} from './treatment-plans.dto.js';

/** A plan of a patient the user may not see answers 404 on every route here. Every change answers with the plan as it is now. */
@Controller('dashboard/treatment-plans')
export class TreatmentPlansController {
  constructor(private readonly plans: TreatmentPlansService) {}

  @Get()
  @RequirePermission('treatmentPlans.view')
  async list(@CurrentUser() user: AuthUser, @Query() query: PlanListDto) {
    const [items, total] = await this.plans.list(user, query);
    return new Page(items.map(toPlanItem), total, query);
  }

  /** Steps are left and the patient has no coming appointment: someone should call them. */
  @Get('stalled')
  @RequirePermission('treatmentPlans.view')
  async stalled(@CurrentUser() user: AuthUser, @Query() query: StalledListDto) {
    const [items, total] = await this.plans.listStalled(user, query);
    return new Page(items.map(toPlanItem), total, query);
  }

  @Get(':id')
  @RequirePermission('treatmentPlans.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toPlanResponse(await this.plans.get(user, id));
  }

  /** A draft, of the doctor who writes it. */
  @Post()
  @RequirePermission('treatmentPlans.create')
  async create(@CurrentUser() user: AuthUser, @Body() dto: CreatePlanDto) {
    return this.read(user, await this.plans.create(user, dto));
  }

  // Only the doctor of the plan, whatever anyone else's permissions are.

  @Patch(':id')
  @RequirePermission('treatmentPlans.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePlanDto,
  ) {
    await this.plans.updateText(user, id, dto);
    return this.read(user, id);
  }

  @Post(':id/medications')
  @RequirePermission('treatmentPlans.update')
  async addMedications(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { medications }: AddMedicationsDto,
  ) {
    await this.plans.addMedications(user, id, medications);
    return this.read(user, id);
  }

  @Post(':id/medications/:medicationId/stop')
  @HttpCode(200)
  @RequirePermission('treatmentPlans.update')
  async stopMedication(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('medicationId', ParseUUIDPipe) medicationId: string,
    @Body() { reason }: PlanReasonDto,
  ) {
    await this.plans.stopMedication(user, id, medicationId, reason);
    return this.read(user, id);
  }

  /** In a draft only. */
  @Delete(':id/medications/:medicationId')
  @RequirePermission('treatmentPlans.update')
  async removeMedication(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('medicationId', ParseUUIDPipe) medicationId: string,
  ) {
    await this.plans.removeMedication(user, id, medicationId);
    return this.read(user, id);
  }

  @Post(':id/steps')
  @RequirePermission('treatmentPlans.update')
  async addSteps(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { steps }: AddStepsDto,
  ) {
    await this.plans.addSteps(user, id, steps);
    return this.read(user, id);
  }

  /** Until the patient accepts it. */
  @Patch(':id/steps/:stepId')
  @RequirePermission('treatmentPlans.update')
  async updateStep(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('stepId', ParseUUIDPipe) stepId: string,
    @Body() dto: UpdateStepDto,
  ) {
    await this.plans.updateStep(user, id, stepId, dto);
    return this.read(user, id);
  }

  @Delete(':id/steps/:stepId')
  @RequirePermission('treatmentPlans.update')
  async removeStep(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('stepId', ParseUUIDPipe) stepId: string,
  ) {
    await this.plans.removeStep(user, id, stepId);
    return this.read(user, id);
  }

  /** What was not done of an accepted step. */
  @Post(':id/steps/:stepId/cancel')
  @HttpCode(200)
  @RequirePermission('treatmentPlans.update')
  async cancelStep(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('stepId', ParseUUIDPipe) stepId: string,
    @Body() dto: CancelStepDto,
  ) {
    await this.plans.cancelStep(user, id, stepId, dto);
    return this.read(user, id);
  }

  /** The patient sees it from now on. */
  @Post(':id/present')
  @HttpCode(200)
  @RequirePermission('treatmentPlans.update')
  async present(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.plans.present(user, id);
    return this.read(user, id);
  }

  /** For a medicine without an end. A plan with nothing left finishes by itself. */
  @Post(':id/finish')
  @HttpCode(200)
  @RequirePermission('treatmentPlans.update')
  async finish(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.plans.finish(user, id);
    return this.read(user, id);
  }

  // What the patient decided, recorded by any of the staff.

  @Post(':id/accept')
  @HttpCode(200)
  @RequirePermission('treatmentPlans.update')
  async accept(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AcceptDto,
  ) {
    await this.plans.accept(user, id, dto);
    return this.read(user, id);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermission('treatmentPlans.update')
  async reject(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: RejectDto,
  ) {
    await this.plans.reject(user, id, reason ?? null);
    return this.read(user, id);
  }

  @Post(':id/stop')
  @HttpCode(200)
  @RequirePermission('treatmentPlans.update')
  async stop(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { reason }: PlanReasonDto,
  ) {
    await this.plans.stop(user, id, reason);
    return this.read(user, id);
  }

  @Post(':id/resume')
  @HttpCode(200)
  @RequirePermission('treatmentPlans.update')
  async resume(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.plans.resume(user, id);
    return this.read(user, id);
  }

  /** It opens the file to the new doctor, so it needs `patients.assignDoctors` too. */
  @Patch(':id/doctor')
  @RequirePermission('treatmentPlans.update')
  async changeDoctor(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { doctorId }: PlanDoctorDto,
  ) {
    await this.plans.changeDoctor(user, id, doctorId);
    return this.read(user, id);
  }

  private async read(user: AuthUser, id: string) {
    return toPlanResponse(await this.plans.read(user, id));
  }
}
