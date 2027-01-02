import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { onConstraint } from '../../errors/on-constraint.js';
import {
  FilesService,
  type ImageResponse,
  type LinkImage,
} from '../../files/services/files.service.js';
import type { Clinic, ClinicStatus } from '../clinic.entity.js';
import { ClinicsRepository } from '../clinics.repository.js';

export const clinicList: ListConfig = {
  alias: 'clinic',
  filters: { selfRegistered: { column: 'clinic.selfRegistered', op: 'eq' } },
  search: ['clinic.nameAr', 'clinic.nameEn'],
  sort: { name: 'clinic.nameAr', createdAt: 'clinic.createdAt' },
  defaultSort: '-createdAt',
};
export const branchList: ListConfig = {
  ...clinicList,
  filters: {
    clinicId: { column: 'clinic.parentId', op: 'eq' },
    disabled: { column: 'clinic.disabledAt', op: 'isSet' },
  },
  defaultSort: 'name',
};

/** What a branch has too. */
export type PlaceData = Pick<Clinic, 'nameAr'> &
  Partial<
    Pick<
      Clinic,
      | 'nameEn'
      | 'phone'
      | 'whatsapp'
      | 'email'
      | 'addressAr'
      | 'addressEn'
      | 'mapUrl'
    >
  >;
export type ClinicData = PlaceData &
  Partial<
    Pick<
      Clinic,
      | 'aboutAr'
      | 'aboutEn'
      | 'facebookUrl'
      | 'instagramUrl'
      | 'tiktokUrl'
      | 'isPublished'
    >
  >;
export type NewClinic = Pick<Clinic, 'nameAr'> &
  Partial<
    Pick<
      Clinic,
      'nameEn' | 'slug' | 'approvedAt' | 'confirmedAt' | 'selfRegistered'
    >
  >;

export interface ClinicAccess {
  clinic: Clinic;
  /** `clinic` itself, unless it is a branch. */
  mainClinic: Clinic;
  /** The main clinic and its branches, the disabled ones too. */
  family: Clinic[];
}

export type PlaceKind = 'main' | 'branch';

const refused = onConstraint({
  clinics_slug_key: 'CLINIC_SLUG_TAKEN',
  clinics_branch_name_key: 'BRANCH_NAME_TAKEN',
  clinics_arabic_first: 'ARABIC_TEXT_REQUIRED',
});

@Injectable()
export class ClinicsService {
  constructor(
    private readonly clinics: ClinicsRepository,
    private readonly files: FilesService,
  ) {}

  /** Null when the clinic or its main clinic is disabled or not confirmed yet: its accounts cannot get in. */
  async accessOf(clinicId: string): Promise<ClinicAccess | null> {
    const family = await this.clinics.findFamily(clinicId);
    const clinic = family.find(({ id }) => id === clinicId);
    const mainClinic = family.find(({ parentId }) => !parentId);
    if (!clinic || !mainClinic) return null;
    if (clinic.disabledAt || mainClinic.disabledAt || !mainClinic.confirmedAt) {
      return null;
    }
    return { clinic, mainClinic, family };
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
  familyOf(mainClinicId: string): Promise<Clinic[]> {
    return this.clinics.findFamily(mainClinicId);
  }

  async familyIds(mainClinicId: string): Promise<string[]> {
    return (await this.familyOf(mainClinicId)).map(({ id }) => id);
  }

  /** The next file number of a main clinic. Until the transaction ends, nobody else in the clinic gets one. */
  nextPatientNumber(
    manager: EntityManager,
    mainClinicId: string,
  ): Promise<number> {
    return this.clinics.nextNumber(
      manager,
      mainClinicId,
      'last_patient_number',
    );
  }

  /** The same for invoices. */
  nextInvoiceNumber(
    manager: EntityManager,
    mainClinicId: string,
  ): Promise<number> {
    return this.clinics.nextNumber(
      manager,
      mainClinicId,
      'last_invoice_number',
    );
  }

  /** A clinic that registered itself, before its owner confirms the email. */
  async isUnconfirmed(clinicId: string): Promise<boolean> {
    const clinic = await this.clinics.findById(clinicId);
    return clinic !== null && !clinic.confirmedAt && !clinic.disabledAt;
  }

  /** Nobody new works in a place that is closed. */
  async assertOpen(clinicId: string): Promise<void> {
    if (!(await this.accessOf(clinicId))) {
      throw new AppException(HttpStatus.CONFLICT, 'CLINIC_DISABLED');
    }
  }

  /** What a visitor of the website may see of a clinic: itself and its branches, without the disabled ones. */
  async openPlacesOf(
    clinicId: string,
  ): Promise<{ mainClinicId: string; places: Clinic[] }> {
    const access = await this.accessOf(clinicId);
    if (!access?.mainClinic.approvedAt || !access.mainClinic.isPublished) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    return {
      mainClinicId: access.mainClinic.id,
      places: access.family.filter(
        ({ id, parentId, disabledAt }) =>
          (id === clinicId || parentId === clinicId) && !disabledAt,
      ),
    };
  }

  /** For the website: the clinic and its open branches, by the name in its link. */
  async getPage(slug: string): Promise<{ clinic: Clinic; branches: Clinic[] }> {
    const clinic = await this.clinics.findBySlug(slug);
    if (!clinic) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    const { places } = await this.openPlacesOf(clinic.id);
    return { clinic, branches: places.filter(({ parentId }) => parentId) };
  }

  /** One the user may see. A branch is not found as a main clinic, or the reverse. */
  async find(user: AuthUser, kind: PlaceKind, id: string): Promise<Clinic> {
    const clinic = user.clinicIds.includes(id)
      ? await this.clinics.findById(id)
      : null;
    if (!clinic || (kind === 'main') !== !clinic.parentId) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    return clinic;
  }

  async update(
    user: AuthUser,
    kind: PlaceKind,
    id: string,
    changes: Partial<ClinicData>,
  ): Promise<Clinic> {
    await this.find(user, kind, id);
    await this.clinics
      .update(user.clinicIds, id, { ...changes })
      .catch(refused);
    return this.find(user, kind, id);
  }

  listBranches(
    user: AuthUser,
    query: ListQueryDto,
  ): Promise<[Clinic[], number]> {
    return this.clinics.listBranches(user.clinicIds, query, branchList);
  }

  async createBranch(
    user: AuthUser,
    clinicId: string,
    data: PlaceData,
  ): Promise<Clinic> {
    const { id: parentId } = await this.find(user, 'main', clinicId);
    const { id } = await this.clinics
      .insert({ ...data, parentId })
      .catch(refused);
    // The new branch is not in `user.clinicIds` yet.
    return this.get(id);
  }

  /** Its accounts stop at once. Its data stays, for whoever sees the whole clinic. */
  async setBranchDisabled(
    user: AuthUser,
    id: string,
    disabled: boolean,
  ): Promise<void> {
    const branch = await this.find(user, 'branch', id);
    if (Boolean(branch.disabledAt) === disabled) return;
    await this.clinics.update(user.clinicIds, id, {
      disabledAt: disabled ? new Date() : null,
    });
  }

  // For the super admin, over all clinics.

  listMain(
    query: ListQueryDto & { status?: ClinicStatus },
  ): Promise<[Clinic[], number]> {
    return this.clinics.listMain(query, clinicList);
  }

  countBranches(mainIds: string[]): Promise<Map<string, number>> {
    return this.clinics.countBranches(mainIds);
  }

  async getMain(id: string): Promise<Clinic> {
    const clinic = await this.get(id);
    if (clinic.parentId) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    return clinic;
  }

  createMain(manager: EntityManager, data: NewClinic): Promise<Clinic> {
    return this.clinics.insert(data, manager).catch(refused);
  }

  /** Null removes the clinic's page. */
  async setSlug(id: string, slug: string | null): Promise<Clinic> {
    await this.getMain(id);
    await this.clinics.update([id], id, { slug }).catch(refused);
    return this.getMain(id);
  }

  /** Returns false when it was approved before. */
  async approve(id: string): Promise<boolean> {
    const { confirmedAt } = await this.getMain(id);
    if (!confirmedAt) {
      throw new AppException(HttpStatus.CONFLICT, 'CLINIC_UNCONFIRMED');
    }
    return this.clinics.approve(id);
  }

  /** Once the owner who registered it confirms the email. Returns false when it was confirmed before. */
  confirm(manager: EntityManager, id: string): Promise<boolean> {
    return this.clinics.confirm(manager, id);
  }

  /** Locks the registrations nobody confirmed, for the transaction that deletes them. */
  lockUnconfirmed(
    manager: EntityManager,
    createdBefore: Date,
  ): Promise<string[]> {
    return this.clinics.lockUnconfirmed(manager, createdBefore);
  }

  deleteUnconfirmed(manager: EntityManager, ids: string[]): Promise<void> {
    return this.clinics.deleteWith(manager, ids);
  }

  async disable(id: string): Promise<void> {
    await this.getMain(id);
    await this.clinics.update([id], id, { disabledAt: new Date() });
  }

  async enable(id: string): Promise<void> {
    await this.getMain(id);
    await this.clinics.update([id], id, { disabledAt: null });
  }

  async logoOf({ logoFileId }: Clinic): Promise<ImageResponse | null> {
    return (await this.files.imagesOf([logoFileId])).get(logoFileId) ?? null;
  }

  async setLogo(
    user: AuthUser,
    id: string,
    upload: Buffer | undefined,
  ): Promise<ImageResponse> {
    await this.find(user, 'main', id);
    return this.files.setImage(
      {
        purpose: 'clinicLogo',
        clinicId: id,
        uploadedBy: user.id,
        link: this.linkLogo(id),
      },
      upload,
    );
  }

  async removeLogo(user: AuthUser, id: string): Promise<void> {
    await this.find(user, 'main', id);
    await this.files.removeImage(this.linkLogo(id));
  }

  private async get(id: string): Promise<Clinic> {
    const clinic = await this.clinics.findById(id);
    if (!clinic) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return clinic;
  }

  private linkLogo(id: string): LinkImage {
    return async (manager, fileId) => {
      const old = await this.clinics.replaceLogo(manager, id, fileId);
      if (old === undefined) {
        throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
      }
      return old;
    };
  }
}
