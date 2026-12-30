import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { onConstraint } from '../../errors/on-constraint.js';
import type { User } from '../../users/user.entity.js';
import { UsersService } from '../../users/services/users.service.js';
import { ClinicSpecializationsRepository } from '../clinic-specializations.repository.js';
import { SpecializationDoctorsRepository } from '../specialization-doctors.repository.js';
import type {
  ClinicSpecialization,
  Specialization,
  SpecializationTime,
} from '../specialization.entities.js';
import { SpecializationTimesRepository } from '../specialization-times.repository.js';
import {
  SpecializationsService,
  type WithImages,
} from './specializations.service.js';

export const clinicSpecializationList: ListConfig = {
  alias: 'own',
  filters: {
    clinicId: { column: 'own.clinicId', op: 'eq' },
    isVisible: { column: 'own.isVisible', op: 'eq' },
  },
  search: ['specialization.nameAr', 'specialization.nameEn'],
  sort: { name: 'specialization.nameAr', createdAt: 'own.createdAt' },
  defaultSort: 'name',
};

type Changes = Partial<
  Pick<ClinicSpecialization, 'descriptionAr' | 'descriptionEn' | 'isVisible'>
>;
export type ClinicSpecializationDetails = WithImages<ClinicSpecialization>;

export interface SpecializationPage {
  details: ClinicSpecializationDetails;
  places: Clinic[];
  doctors: { doctor: User; times: SpecializationTime[] }[];
}

/** The specializations each clinic chose, and their doctors. */
@Injectable()
export class ClinicSpecializationsService {
  constructor(
    private readonly own: ClinicSpecializationsRepository,
    private readonly doctors: SpecializationDoctorsRepository,
    private readonly times: SpecializationTimesRepository,
    private readonly specializations: SpecializationsService,
    private readonly clinics: ClinicsService,
    private readonly users: UsersService,
  ) {}

  async list(
    user: AuthUser,
    query: ListQueryDto,
  ): Promise<[ClinicSpecializationDetails[], number]> {
    const [rows, total] = await this.own.list(
      user.roleClinicIds,
      query,
      clinicSpecializationList,
    );
    return [await this.withImages(rows), total];
  }

  async add(
    user: AuthUser,
    {
      clinicId,
      specializationId,
      ...data
    }: { clinicId: string; specializationId: string } & Changes,
  ): Promise<ClinicSpecializationDetails> {
    const mainId = await this.clinics.mainIdOf(user.clinicIds, clinicId);
    assertChanges(user, mainId);
    const { disabledAt } = await this.specializations.find(specializationId);
    if (disabledAt) {
      throw new AppException(HttpStatus.CONFLICT, 'SPECIALIZATION_DISABLED');
    }
    const { id } = await this.own
      .insert(user.clinicIds, { ...data, clinicId: mainId, specializationId })
      .catch(
        onConstraint({
          clinic_specializations_once: 'SPECIALIZATION_ALREADY_ADDED',
        }),
      );
    return this.get(user, id);
  }

  async update(
    user: AuthUser,
    id: string,
    changes: Changes,
  ): Promise<ClinicSpecializationDetails> {
    await this.findEditable(user, id);
    await this.own.update(user.clinicIds, id, { ...changes });
    return this.get(user, id);
  }

  /** The foreign keys answer RECORD_IN_USE while it has doctors or services. */
  async remove(user: AuthUser, id: string): Promise<void> {
    await this.findEditable(user, id);
    await this.own.delete(user.clinicIds, id);
  }

  async listDoctors(
    user: AuthUser,
    id: string,
    query: ListQueryDto,
  ): Promise<[User[], number]> {
    const { clinicId } = await this.find(user, id);
    return this.users.listAmong(
      await this.clinics.familyIds(clinicId),
      await this.doctors.userIdsOf([clinicId], id),
      query,
    );
  }

  async addDoctor(user: AuthUser, id: string, userId: string): Promise<void> {
    const { clinicId } = await this.findEditable(user, id);
    await this.assertStaff(clinicId, userId);
    await this.doctors
      .insert(user.clinicIds, { clinicId, clinicSpecializationId: id, userId })
      .catch(
        onConstraint({
          clinic_specialization_doctors_once: 'DOCTOR_ALREADY_ADDED',
        }),
      );
  }

  /** Deletes the doctor's times in this specialization too. */
  async removeDoctor(
    user: AuthUser,
    id: string,
    userId: string,
  ): Promise<void> {
    await this.findEditable(user, id);
    const doctor = await this.doctors.findDoctor(user.clinicIds, id, userId);
    if (!doctor) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    await this.doctors.delete(user.clinicIds, doctor.id);
  }

  /** A branch account sees the specializations of its main clinic. */
  async find(user: AuthUser, id: string): Promise<ClinicSpecialization> {
    const row = await this.own.findById(user.roleClinicIds, id);
    if (!row) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return row;
  }

  /** `find()`, for an account that may change what the whole clinic shares. */
  async findEditable(
    user: AuthUser,
    id: string,
  ): Promise<ClinicSpecialization> {
    const row = await this.find(user, id);
    assertChanges(user, row.clinicId);
    return row;
  }

  /** Checks that this active account works in the clinic or one of its branches. */
  async assertStaff(mainClinicId: string, userId: string): Promise<void> {
    const family = await this.clinics.familyIds(mainClinicId);
    if ((await this.users.findActive(family, [userId])).length === 0) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
  }

  /** Whether the clinic put this account in any of its specializations. */
  isDoctor(mainClinicId: string, userId: string): Promise<boolean> {
    return this.doctors.existsFor([mainClinicId], userId);
  }

  /** The active doctors of a specialization. */
  async doctorsOf(
    mainClinicId: string,
    clinicSpecializationId: string,
  ): Promise<User[]> {
    return this.users.findActive(
      await this.clinics.familyIds(mainClinicId),
      await this.doctors.userIdsOf([mainClinicId], clinicSpecializationId),
    );
  }

  /** For the names in old records, by id. */
  async namesOf(
    mainClinicId: string,
    ids: string[],
  ): Promise<Map<string, Specialization>> {
    const rows = await this.own.findAll([mainClinicId], ids);
    return new Map(rows.map(({ id, specialization }) => [id, specialization]));
  }

  // For the website: `clinicId` is any clinic or branch, from a visitor.

  async listVisible(
    clinicId: string,
    query: ListQueryDto,
  ): Promise<[ClinicSpecializationDetails[], number]> {
    const { mainClinicId } = await this.clinics.openPlacesOf(clinicId);
    const [rows, total] = await this.own.listVisible(mainClinicId, query, {
      ...clinicSpecializationList,
      filters: {},
    });
    return [await this.withImages(rows), total];
  }

  async visibleIdsOf(mainClinicId: string): Promise<string[]> {
    return this.own.findVisibleIds(mainClinicId);
  }

  /** The specialization with its working doctors and their times in the open places. */
  async getPage(clinicId: string, slug: string): Promise<SpecializationPage> {
    const { mainClinicId, places } = await this.clinics.openPlacesOf(clinicId);
    const row = await this.own.findVisibleBySlug(mainClinicId, slug);
    if (!row) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    const [details] = await this.withImages([row]);
    const doctors = await this.doctorsOf(mainClinicId, row.id);
    const times = await this.times.findWeek(
      places.map(({ id }) => id),
      row.id,
    );
    return {
      details,
      places,
      doctors: doctors.map((doctor) => ({
        doctor,
        times: times.filter(({ userId }) => userId === doctor.id),
      })),
    };
  }

  private async get(
    user: AuthUser,
    id: string,
  ): Promise<ClinicSpecializationDetails> {
    const [details] = await this.withImages([await this.find(user, id)]);
    return details;
  }

  private withImages(
    rows: ClinicSpecialization[],
  ): Promise<ClinicSpecializationDetails[]> {
    return this.specializations.withImages(
      rows,
      ({ specialization }) => specialization,
    );
  }
}

/** A branch account sees what its clinic shares, but does not change it. */
function assertChanges(user: AuthUser, mainClinicId: string): void {
  if (!user.clinicIds.includes(mainClinicId)) {
    throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN');
  }
}
