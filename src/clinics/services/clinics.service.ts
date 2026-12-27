import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import {
  FilesService,
  type ImageResponse,
  type LinkImage,
} from '../../files/services/files.service.js';
import type { Clinic } from '../clinic.entity.js';
import { ClinicsRepository } from '../clinics.repository.js';

export const clinicList: ListConfig = {
  alias: 'clinic',
  filters: {},
  search: ['clinic.nameAr', 'clinic.nameEn'],
  sort: { name: 'clinic.nameAr', createdAt: 'clinic.createdAt' },
  defaultSort: '-createdAt',
};

export interface ClinicAccess {
  clinic: Clinic;
  /** `clinic` itself, unless it is a branch. */
  mainClinic: Clinic;
  mainClinicId: string;
  /** What an account of this clinic may use: a branch, or a main clinic with its branches. */
  clinicIds: string[];
}

@Injectable()
export class ClinicsService {
  constructor(
    private readonly clinics: ClinicsRepository,
    private readonly files: FilesService,
  ) {}

  /** Null when the clinic or its main clinic is disabled: its accounts cannot get in. */
  async accessOf(clinicId: string): Promise<ClinicAccess | null> {
    const family = await this.clinics.findFamily(clinicId);
    const own = family.find(({ id }) => id === clinicId);
    if (!own) return null;
    const main = own.parentId
      ? family.find(({ id }) => id === own.parentId)
      : own;
    if (!main || own.disabledAt || main.disabledAt) return null;
    return {
      clinic: own,
      mainClinic: main,
      mainClinicId: main.id,
      clinicIds: family
        .filter(({ id, parentId }) => id === clinicId || parentId === clinicId)
        .map(({ id }) => id),
    };
  }

  // shortcut: every id on every super admin request, use a flag instead of a list when there are thousands of clinics.
  allIds(): Promise<string[]> {
    return this.clinics.findAllIds();
  }

  /** The main clinic of a clinic in `clinicIds`. Another clinic answers as if it does not exist. */
  async mainIdOf(clinicIds: string[], clinicId: string): Promise<string> {
    const clinic = clinicIds.includes(clinicId)
      ? await this.clinics.findById(clinicId)
      : null;
    if (!clinic) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return clinic.parentId ?? clinic.id;
  }

  /** A main clinic and its branches, the disabled ones too. */
  async familyIds(mainClinicId: string): Promise<string[]> {
    const family = await this.clinics.findFamily(mainClinicId);
    return family.map(({ id }) => id);
  }

  /** What a visitor of the website may see of a clinic: itself and its branches, without the disabled ones. */
  async openPlacesOf(
    clinicId: string,
  ): Promise<{ mainClinicId: string; places: Clinic[] }> {
    const access = await this.accessOf(clinicId);
    if (!access) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return {
      mainClinicId: access.mainClinicId,
      places: await this.clinics.findOpen(access.clinicIds),
    };
  }

  listMain(query: ListQueryDto): Promise<[Clinic[], number]> {
    return this.clinics.listMain(query, clinicList);
  }

  createMain(
    manager: EntityManager,
    names: { nameAr: string; nameEn?: string },
  ): Promise<Clinic> {
    return this.clinics.insertMain(manager, names);
  }

  async disable(id: string): Promise<void> {
    await this.setDisabledAt(id, new Date());
  }

  async enable(id: string): Promise<void> {
    await this.setDisabledAt(id, null);
  }

  async setLogo(
    user: AuthUser,
    id: string,
    upload: Buffer | undefined,
  ): Promise<ImageResponse> {
    await this.assertMain(user, id);
    return this.files.setImage(
      {
        purpose: 'clinicLogo',
        clinicId: id,
        uploadedBy: user.id,
        link: this.logoOf(id),
      },
      upload,
    );
  }

  async removeLogo(user: AuthUser, id: string): Promise<void> {
    await this.assertMain(user, id);
    await this.files.removeImage(this.logoOf(id));
  }

  /** A branch has no logo of its own. */
  private async assertMain(user: AuthUser, id: string): Promise<void> {
    if ((await this.mainIdOf(user.clinicIds, id)) !== id) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
  }

  private logoOf(id: string): LinkImage {
    return async (manager, fileId) => {
      const old = await this.clinics.replaceLogo(manager, id, fileId);
      if (old === undefined) {
        throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
      }
      return old;
    };
  }

  private async setDisabledAt(id: string, at: Date | null): Promise<void> {
    if (!(await this.clinics.setDisabledAt(id, at))) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
  }
}
