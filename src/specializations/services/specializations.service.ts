import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { onConstraint } from '../../errors/on-constraint.js';
import {
  FilesService,
  type ImageResponse,
  type LinkImage,
} from '../../files/services/files.service.js';
import type { Specialization } from '../specialization.entities.js';
import { SpecializationsRepository } from '../specializations.repository.js';

export const specializationList: ListConfig = {
  alias: 'specialization',
  filters: { disabled: { column: 'specialization.disabledAt', op: 'isSet' } },
  search: ['specialization.nameAr', 'specialization.nameEn'],
  sort: {
    name: 'specialization.nameAr',
    createdAt: 'specialization.createdAt',
  },
  defaultSort: 'name',
};

type SpecializationData = Pick<Specialization, 'nameAr' | 'slug'> &
  Partial<
    Pick<
      Specialization,
      'nameEn' | 'descriptionAr' | 'descriptionEn' | 'color' | 'moduleKey'
    >
  >;

export interface WithImages<T> {
  row: T;
  icon: ImageResponse | null;
  image: ImageResponse | null;
}
export type SpecializationDetails = WithImages<Specialization> & {
  clinicsCount: number;
};

const imageKinds = {
  icon: { column: 'iconFileId', purpose: 'specializationIcon' },
  image: { column: 'imageFileId', purpose: 'specializationImage' },
} as const;
export type SpecializationImage = keyof typeof imageKinds;

const taken = onConstraint({
  specializations_name_ar_key: 'SPECIALIZATION_NAME_TAKEN',
  specializations_name_en_key: 'SPECIALIZATION_NAME_TAKEN',
  specializations_slug_key: 'SPECIALIZATION_SLUG_TAKEN',
});

/** The super admin's list, which clinics choose from. */
@Injectable()
export class SpecializationsService {
  constructor(
    private readonly specializations: SpecializationsRepository,
    private readonly clinics: ClinicsService,
    private readonly files: FilesService,
  ) {}

  async list(query: ListQueryDto): Promise<[SpecializationDetails[], number]> {
    const [rows, total] = await this.specializations.list(
      query,
      specializationList,
    );
    return [await this.detailsOf(rows), total];
  }

  /** What the clinic can still add. */
  async listAvailable(
    user: AuthUser,
    clinicId: string,
    query: ListQueryDto,
  ): Promise<[WithImages<Specialization>[], number]> {
    const mainId = await this.clinics.mainIdOf(user.clinicIds, clinicId);
    const [rows, total] = await this.specializations.listAvailable(
      mainId,
      query,
      specializationList,
    );
    return [await this.withImages(rows, (row) => row), total];
  }

  async get(id: string): Promise<SpecializationDetails> {
    const [details] = await this.detailsOf([await this.find(id)]);
    return details;
  }

  /** The row alone, or NOT_FOUND. */
  async find(id: string): Promise<Specialization> {
    const row = await this.specializations.findById(id);
    if (!row) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return row;
  }

  async create(data: SpecializationData): Promise<SpecializationDetails> {
    return this.get(await this.specializations.insert(data).catch(taken));
  }

  async update(
    id: string,
    changes: Partial<SpecializationData>,
  ): Promise<SpecializationDetails> {
    await this.specializations.update(id, { ...changes }).catch(taken);
    return this.get(id);
  }

  /** Clinics that have it keep it, on their website too. No other clinic can add it. */
  async disable(id: string): Promise<void> {
    await this.find(id);
    await this.specializations.update(id, { disabledAt: new Date() });
  }

  async enable(id: string): Promise<void> {
    await this.find(id);
    await this.specializations.update(id, { disabledAt: null });
  }

  /** The foreign key of `clinic_specializations` answers RECORD_IN_USE while a clinic has it. */
  async delete(id: string): Promise<void> {
    await this.files.deleteWithImages(async (manager) => {
      const fileIds = await this.specializations.delete(manager, id);
      if (!fileIds) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
      return fileIds;
    });
  }

  async setImage(
    user: AuthUser,
    id: string,
    kind: SpecializationImage,
    upload: Buffer | undefined,
  ): Promise<ImageResponse> {
    await this.find(id);
    return this.files.setImage(
      {
        purpose: imageKinds[kind].purpose,
        clinicId: null,
        uploadedBy: user.id,
        link: this.imageOf(id, kind),
      },
      upload,
    );
  }

  async removeImage(id: string, kind: SpecializationImage): Promise<void> {
    await this.files.removeImage(this.imageOf(id, kind));
  }

  /** Adds the images of the specialization that belongs to each row. */
  async withImages<T>(
    rows: T[],
    specializationOf: (row: T) => Specialization,
  ): Promise<WithImages<T>[]> {
    const images = await this.files.imagesOf(
      rows.flatMap((row) => {
        const { iconFileId, imageFileId } = specializationOf(row);
        return [iconFileId, imageFileId];
      }),
    );
    return rows.map((row) => {
      const { iconFileId, imageFileId } = specializationOf(row);
      return {
        row,
        icon: images.get(iconFileId) ?? null,
        image: images.get(imageFileId) ?? null,
      };
    });
  }

  private async detailsOf(
    rows: Specialization[],
  ): Promise<SpecializationDetails[]> {
    const counts = await this.specializations.countClinics(
      rows.map(({ id }) => id),
    );
    return (await this.withImages(rows, (row) => row)).map((details) => ({
      ...details,
      clinicsCount: counts.get(details.row.id) ?? 0,
    }));
  }

  private imageOf(id: string, kind: SpecializationImage): LinkImage {
    return async (manager, fileId) => {
      const old = await this.specializations.replaceFile(
        manager,
        id,
        imageKinds[kind].column,
        fileId,
      );
      if (old === undefined) {
        throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
      }
      return old;
    };
  }
}
