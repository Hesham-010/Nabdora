import { Body, Controller, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { toVisitResponse } from '../../visits/dashboard/visits.dto.js';
import { PlanStepsService } from '../services/plan-steps.service.js';
import { PlanWorkDto } from './treatment-plans.dto.js';

@Controller('dashboard/visits/:id/plan-work')
export class PlanWorkController {
  constructor(private readonly steps: PlanStepsService) {}

  /** By the doctor of the visit, until it is closed. Any doctor of the specialization does a step, not only the one of the plan. */
  @Put()
  @RequirePermission('visits.update')
  async record(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() { work }: PlanWorkDto,
  ) {
    return toVisitResponse(await this.steps.record(user, id, work));
  }
}
