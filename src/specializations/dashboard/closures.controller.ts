import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { Page } from '../../response/response.interceptor.js';
import { DoctorScheduleService } from '../services/doctor-schedule.service.js';
import {
  AddClosureDto,
  ClosureListDto,
  toClosureResponse,
} from './closures.dto.js';

@Controller('dashboard/closures')
export class ClosuresController {
  constructor(private readonly schedule: DoctorScheduleService) {}

  @Get()
  @RequirePermission('doctorSchedules.view')
  async list(@CurrentUser() user: AuthUser, @Query() query: ClosureListDto) {
    const [items, total] = await this.schedule.listClosures(user, query);
    return new Page(items.map(toClosureResponse), total, query);
  }

  @Post()
  @RequirePermission('doctorSchedules.update')
  async add(@CurrentUser() user: AuthUser, @Body() dto: AddClosureDto) {
    return toClosureResponse(await this.schedule.addClosure(user, dto));
  }

  @Delete(':id')
  @HttpCode(204)
  @RequirePermission('doctorSchedules.update')
  async delete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    await this.schedule.deleteClosure(user, id);
  }
}
