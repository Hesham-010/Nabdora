import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { SignedInPatient } from '../../auth/access.decorators.js';
import type { AuthPatient } from '../../auth/principals.js';
import type { Lang } from '../../i18n/messages.js';
import { ReqLang } from '../../i18n/translate.js';
import { Page } from '../../response/response.interceptor.js';
import { FileListDto, OpenFileDto } from '../dashboard/patient-files.dto.js';
import { PrivateFile, toFileResponse } from '../file-response.js';
import { MyFilesService } from '../services/my-files.service.js';
import { toMyDocument, toMyFile, toMyHistory } from './my-files.dto.js';

/** A patient reads their own files and their children's, in every clinic. A file that is not theirs answers 404. */
@Controller('website/my-files')
export class MyFilesController {
  constructor(private readonly files: MyFilesService) {}

  @Get()
  @SignedInPatient()
  async list(@CurrentUser() account: AuthPatient, @ReqLang() lang: Lang) {
    return (await this.files.list(account)).map((file) => toMyFile(file, lang));
  }

  @Get(':id/medical-history')
  @SignedInPatient()
  async history(
    @CurrentUser() account: AuthPatient,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return toMyHistory(await this.files.openHistory(account, id));
  }

  @Get(':id/documents')
  @SignedInPatient()
  async documents(
    @CurrentUser() account: AuthPatient,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: FileListDto,
  ) {
    const [items, total] = await this.files.listDocuments(account, id, query);
    return new Page(items.map(toMyDocument), total, query);
  }

  @Get(':id/documents/:documentId')
  @SignedInPatient()
  @PrivateFile()
  async open(
    @CurrentUser() account: AuthPatient,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('documentId', ParseUUIDPipe) documentId: string,
    @Query() { preview }: OpenFileDto,
  ) {
    return toFileResponse(
      await this.files.openDocument(account, id, documentId, preview),
      documentId,
    );
  }
}
