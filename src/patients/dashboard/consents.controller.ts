import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { PrivateFile, toFileResponse } from '../file-response.js';
import { PatientConsentsService } from '../services/patient-consents.service.js';
import { UploadPatientFile } from '../upload-patient-file.decorator.js';
import {
  AddConsentDto,
  toConsentResponse,
  toPrintedText,
} from './consents.dto.js';

// Before PatientsController in the module, or its ':id' would take 'consent-text'.
@Controller('dashboard/patients')
export class ConsentsController {
  constructor(private readonly consents: PatientConsentsService) {}

  /** The current one, for printing. */
  @Get('consent-text')
  @RequirePermission('patients.view')
  async text(@CurrentUser() user: AuthUser) {
    const { text, clinic } = await this.consents.textFor(user);
    return toPrintedText(text, clinic);
  }

  @Get(':id/consents')
  @RequirePermission('patients.view')
  async list(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return (await this.consents.list(user, id)).map(toConsentResponse);
  }

  @Post(':id/consents')
  @RequirePermission('patients.update')
  @UploadPatientFile()
  async add(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddConsentDto,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return (await this.consents.add(user, id, dto, file?.buffer)).map(
      toConsentResponse,
    );
  }

  /** The signed paper. */
  @Get(':id/consents/:consentId/file')
  @RequirePermission('patients.view')
  @PrivateFile()
  async open(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('consentId', ParseUUIDPipe) consentId: string,
  ) {
    return toFileResponse(
      await this.consents.openPaper(user, id, consentId),
      consentId,
    );
  }

  @Post(':id/consents/:consentId/withdraw')
  @HttpCode(200)
  @RequirePermission('patients.update')
  async withdraw(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('consentId', ParseUUIDPipe) consentId: string,
  ) {
    return (await this.consents.withdraw(user, id, consentId)).map(
      toConsentResponse,
    );
  }
}
