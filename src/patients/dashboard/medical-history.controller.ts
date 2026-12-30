import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { MedicalHistoryService } from '../services/medical-history.service.js';
import {
  AddMedicalItemDto,
  toMedicalHistory,
  UpdateMedicalHistoryDto,
} from './medical-history.dto.js';

@Controller('dashboard/patients/:id/medical-history')
export class MedicalHistoryController {
  constructor(private readonly history: MedicalHistoryService) {}

  @Get()
  @RequirePermission('medicalHistory.view')
  async get(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toMedicalHistory(await this.history.open(user, id));
  }

  @Patch()
  @RequirePermission('medicalHistory.update')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMedicalHistoryDto,
  ) {
    return toMedicalHistory(await this.history.update(user, id, dto));
  }

  @Post('items')
  @RequirePermission('medicalHistory.update')
  async addItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddMedicalItemDto,
  ) {
    return toMedicalHistory(await this.history.addItem(user, id, dto));
  }

  /** Such as a medicine that stopped. */
  @Post('items/:itemId/end')
  @HttpCode(200)
  @RequirePermission('medicalHistory.update')
  async endItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return toMedicalHistory(
      await this.history.closeItem(user, id, itemId, 'end'),
    );
  }

  /** Written by mistake. It stays, with who wrote it, and the patient does not see it. */
  @Post('items/:itemId/void')
  @HttpCode(200)
  @RequirePermission('medicalHistory.update')
  async voidItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return toMedicalHistory(
      await this.history.closeItem(user, id, itemId, 'void'),
    );
  }
}
