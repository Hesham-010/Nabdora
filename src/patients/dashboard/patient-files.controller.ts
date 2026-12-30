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
  UploadedFile,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { RequirePermission } from '../../auth/access.decorators.js';
import type { AuthUser } from '../../auth/principals.js';
import { Page } from '../../response/response.interceptor.js';
import { PrivateFile, toFileResponse } from '../file-response.js';
import { PatientFilesService } from '../services/patient-files.service.js';
import { UploadPatientFile } from '../upload-patient-file.decorator.js';
import {
  AddFileDto,
  FileListDto,
  OpenFileDto,
  toFileItem,
  UpdateFileDto,
} from './patient-files.dto.js';

@Controller('dashboard/patients/:id/files')
export class PatientFilesController {
  constructor(private readonly files: PatientFilesService) {}

  @Get()
  @RequirePermission('patientFiles.view')
  async list(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: FileListDto,
  ) {
    const [items, total, staff] = await this.files.list(user, id, query);
    return new Page(
      items.map((file) => toFileItem(file, staff.get(file.uploadedBy))),
      total,
      query,
    );
  }

  @Post()
  @RequirePermission('patientFiles.create')
  @UploadPatientFile()
  async add(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddFileDto,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return toFileItem(await this.files.add(user, id, dto, file?.buffer));
  }

  /** The file itself. */
  @Get(':fileId')
  @RequirePermission('patientFiles.view')
  @PrivateFile()
  async open(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Query() { preview }: OpenFileDto,
  ) {
    return toFileResponse(
      await this.files.open(user, id, fileId, preview),
      fileId,
    );
  }

  @Patch(':fileId')
  @RequirePermission('patientFiles.create')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @Body() dto: UpdateFileDto,
  ) {
    return toFileItem(await this.files.update(user, id, fileId, dto));
  }

  /** Hides it from everyone. The storage keeps it. */
  @Delete(':fileId')
  @HttpCode(204)
  @RequirePermission('patientFiles.delete')
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    await this.files.remove(user, id, fileId);
  }
}
