import { IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';
import { IfSent, IsDay, IsText } from '../../auth/contact.js';
import { ListQueryDto, ToBoolean } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { User } from '../../users/user.entity.js';
import {
  type FileKind,
  fileKinds,
  type PatientFile,
} from '../patient.entities.js';
import { fileList } from '../services/patient-files.service.js';
import { toStaffName } from './patients.dto.js';

export class FileListDto extends ListQueryDto {
  @IsOptional()
  @IsIn(fileKinds)
  kind?: FileKind;

  /** What was uploaded in one visit. */
  @IsOptional()
  @IsUUID()
  visitId?: string;

  @IsOptional()
  @IsIn(sortOptions(fileList.sort))
  declare sort?: string;
}

/** The text fields beside the file, in a form. */
export class AddFileDto {
  @IsIn(fileKinds)
  kind: FileKind;

  @IsText(200)
  title: string;

  /** The day of the x-ray or the test. */
  @IsOptional()
  @IsDay()
  takenOn?: string;

  /** From the patient, on the website. */
  @IfSent()
  @ToBoolean()
  @IsBoolean()
  isHidden?: boolean;
}

export class UpdateFileDto {
  @IfSent()
  @IsText(200)
  title?: string;

  @IfSent()
  @IsBoolean()
  isHidden?: boolean;
}

export class OpenFileDto {
  /** The small copy, for lists. Images only. */
  @ToBoolean()
  @IsBoolean()
  preview: boolean = false;
}

/** Without an address: a file opens through the API only. */
export const toFileItem = (file: PatientFile, uploader?: User) => ({
  id: file.id,
  kind: file.kind,
  title: file.title,
  takenOn: file.takenOn ?? null,
  mimeType: file.mimeType,
  sizeBytes: file.sizeBytes,
  hasPreview: Boolean(file.previewStorageKey),
  isHidden: file.isHidden,
  visitId: file.visitId ?? null,
  uploadedBy: toStaffName(uploader),
  createdAt: file.createdAt,
});
