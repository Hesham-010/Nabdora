import { HttpStatus, Injectable } from '@nestjs/common';
import { detectContentType } from '@nestjs/storage';
import type { EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { redraw } from '../../files/images.js';
import { PrivateFilesService } from '../../files/services/private-files.service.js';
import type { User } from '../../users/user.entity.js';
import { assertNotFuture } from '../days.js';
import type { Patient, PatientFile } from '../patient.entities.js';
import { PatientFilesRepository } from '../patient-records.repositories.js';
import { PatientAccessService } from './patient-access.service.js';

/** For each main clinic with its branches. */
export const MAX_CLINIC_BYTES = 5 * 1024 ** 3;
const PDF = 'application/pdf';
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', PDF];
const PREVIEW_SIDE = 400;
const PREVIEW_TYPE = 'image/webp';

export const fileList: ListConfig = {
  alias: 'file',
  filters: {
    kind: { column: 'file.kind', op: 'eq' },
    visitId: { column: 'file.visitId', op: 'eq' },
  },
  search: ['file.title'],
  sort: { createdAt: 'file.createdAt', takenOn: 'file.takenOn' },
  defaultSort: '-createdAt',
};

/** The bytes to send. A PDF is only ever downloaded: it can hold code. */
export interface OpenedFile {
  data: Buffer;
  type: string;
  isDownload: boolean;
}

export type FileData = Pick<PatientFile, 'kind' | 'title'> &
  Partial<Pick<PatientFile, 'takenOn' | 'isHidden' | 'visitId'>>;

@Injectable()
export class PatientFilesService {
  constructor(
    private readonly files: PatientFilesRepository,
    private readonly storage: PrivateFilesService,
    private readonly access: PatientAccessService,
  ) {}

  async list(
    user: AuthUser,
    id: string,
    query: ListQueryDto,
  ): Promise<[PatientFile[], number, Map<string | null, User>]> {
    const patient = await this.access.open(user, id, { action: 'filesListed' });
    const [rows, total] = await this.listOf(patient, query);
    const staff = await this.access.staffOf(
      patient.mainClinicId,
      rows.map(({ uploadedBy }) => uploadedBy),
    );
    return [rows, total, staff];
  }

  /** The caller checks that whoever asks may see the patient, and logs it. */
  listOf(
    patient: Patient,
    query: ListQueryDto,
    { forPatient = false } = {},
  ): Promise<[PatientFile[], number]> {
    const list = this.files
      .listOf(patient, query, fileList)
      .andWhere(`file.kind <> 'consent'`);
    if (forPatient) list.andWhere('NOT file.isHidden');
    return list.getManyAndCount();
  }

  async open(
    user: AuthUser,
    id: string,
    fileId: string,
    preview: boolean,
  ): Promise<OpenedFile> {
    const patient = await this.access.open(user, id);
    const file = await this.find(patient, fileId);
    if (file.kind === 'consent') {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    const opened = await this.read(file, preview);
    await this.access.log(undefined, user, patient, {
      action: preview ? 'filePreviewed' : 'fileOpened',
      targetId: fileId,
    });
    return opened;
  }

  /** The caller checks that whoever asks may see the patient, and logs it. */
  async find(patient: Patient, fileId: string): Promise<PatientFile> {
    const file = await this.files.findOneOf(patient, fileId);
    if (!file) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return file;
  }

  async read(file: PatientFile, preview: boolean): Promise<OpenedFile> {
    if (preview && !file.previewStorageKey) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    return {
      data: await this.storage.read(
        preview ? file.previewStorageKey! : file.storageKey,
      ),
      type: preview ? PREVIEW_TYPE : file.mimeType,
      isDownload: !preview && file.mimeType === PDF,
    };
  }

  add(
    user: AuthUser,
    id: string,
    data: FileData,
    upload: Buffer | undefined,
  ): Promise<PatientFile> {
    return this.store(user, id, data, upload, async (_, file) => [
      file,
      { action: 'fileAdded', targetId: file.id },
    ]);
  }

  /**
   * Stores the upload as it came, because saving an x-ray again loses detail,
   * and links it in one transaction with what `write` adds.
   */
  async store<T>(
    user: AuthUser,
    id: string,
    data: FileData,
    upload: Buffer | undefined,
    write: (
      manager: EntityManager,
      file: PatientFile,
      patient: Patient,
    ) => ReturnType<Parameters<typeof this.access.change<T>>[2]>,
  ): Promise<T> {
    assertNotFuture(data.takenOn);
    const { mainClinicId } = await this.access.assertCanChange(user, id);
    if (!upload) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'FILE_REQUIRED');
    }
    // By its content. The name and the type the client sent prove nothing.
    const mimeType = detectContentType(upload);
    if (!mimeType || !ALLOWED_TYPES.includes(mimeType)) {
      throw new AppException(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        'PATIENT_FILE_TYPE_NOT_ALLOWED',
      );
    }
    const preview =
      mimeType === PDF ? null : (await redraw(upload, PREVIEW_SIDE)).data;
    const sizeBytes = upload.length + (preview?.length ?? 0);
    // shortcut: uploads at the same moment can pass the limit by a little, lock it if clinics pay by space.
    if (
      (await this.files.storedBytes(mainClinicId)) + sizeBytes >
      MAX_CLINIC_BYTES
    ) {
      throw new AppException(HttpStatus.CONFLICT, 'STORAGE_FULL');
    }

    const stored: string[] = [];
    try {
      stored.push(await this.storage.store(upload));
      if (preview) stored.push(await this.storage.store(preview));
      return await this.access.change(user, id, async (manager, patient) => {
        const file = await this.files.insertFor(manager, patient, {
          ...data,
          mimeType,
          sizeBytes,
          storageKey: stored[0],
          previewStorageKey: stored[1] ?? null,
          uploadedBy: user.id,
        });
        return write(manager, file, patient);
      });
    } catch (error) {
      if (stored.length > 0) await this.storage.discard(stored);
      throw error;
    }
  }

  async update(
    user: AuthUser,
    id: string,
    fileId: string,
    changes: Partial<Pick<PatientFile, 'title' | 'isHidden'>>,
  ): Promise<PatientFile> {
    const patient = await this.access.change(
      user,
      id,
      async (manager, patient) => {
        const file = await this.findListed(manager, patient, fileId);
        const fields = (['title', 'isHidden'] as const).filter(
          (key) => changes[key] !== undefined && changes[key] !== file[key],
        );
        if (fields.length === 0) return [patient, null];
        await this.files.updateOf(manager, patient, fileId, { ...changes });
        return [patient, { action: 'fileUpdated', fields, targetId: fileId }];
      },
    );
    return this.find(patient, fileId);
  }

  /** The file stays in the storage: nothing medical is lost. */
  remove(user: AuthUser, id: string, fileId: string): Promise<void> {
    return this.access.change(user, id, async (manager, patient) => {
      await this.findListed(manager, patient, fileId);
      await this.files.updateOf(manager, patient, fileId, {
        deletedAt: new Date(),
      });
      return [undefined, { action: 'fileDeleted', targetId: fileId }];
    });
  }

  private async findListed(
    manager: EntityManager,
    patient: Patient,
    fileId: string,
  ): Promise<PatientFile> {
    const file = await this.files.findOneOf(patient, fileId, manager);
    if (!file || file.kind === 'consent') {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    return file;
  }
}
