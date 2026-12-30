import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import { assertNotFuture, isYounger } from '../days.js';
import type { PatientScope } from '../patient-scope.js';
import {
  isActive,
  type MedicalItem,
  type Patient,
} from '../patient.entities.js';
import {
  MedicalItemsRepository,
  PatientConsentsRepository,
  PatientDoctorsRepository,
} from '../patient-records.repositories.js';
import { PatientsRepository } from '../patients.repository.js';
import { PatientAccessService } from './patient-access.service.js';

export const patientList: ListConfig = {
  alias: 'patient',
  filters: {
    clinicId: { column: 'patient.clinicId', op: 'eq' },
    fileNumber: { column: 'patient.fileNumber', op: 'eq' },
    gender: { column: 'patient.gender', op: 'eq' },
    archived: { column: 'patient.archivedAt', op: 'isSet' },
    createdFrom: { column: 'patient.createdAt', op: 'gte' },
    createdBefore: { column: 'patient.createdAt', op: 'lt' },
  },
  search: ['patient.name', 'patient.oldFileNumber'],
  sort: {
    name: 'patient.name',
    fileNumber: 'patient.fileNumber',
    createdAt: 'patient.createdAt',
  },
  defaultSort: '-createdAt',
};
const phones = ['phone', 'secondPhone', 'guardianPhone'] as const;
const listWithPhones: ListConfig = {
  ...patientList,
  search: [...patientList.search, ...phones.map((key) => `patient.${key}`)],
};

/** Hidden without `patients.viewContact`. */
export const contactFields = [...phones, 'address'] as const;

export type PatientData = Pick<Patient, 'name' | 'gender' | 'birthDate'> &
  Partial<
    Pick<
      Patient,
      | 'phone'
      | 'secondPhone'
      | 'isBirthDateEstimated'
      | 'oldFileNumber'
      | 'address'
      | 'adminNotes'
      | 'guardianName'
      | 'guardianRelation'
      | 'guardianPhone'
    >
  >;

/** A patient with the place they go to now. */
export interface PatientRow {
  patient: Patient;
  place: Clinic;
}

export interface PatientDetails extends PatientRow {
  /** False warns the staff. It never stops the work, because of emergencies. */
  hasConsent: boolean;
  canChange: boolean;
  /** Null without `medicalHistory.view`. */
  alerts: MedicalItem[] | null;
}

@Injectable()
export class PatientsService {
  constructor(
    private readonly patients: PatientsRepository,
    private readonly doctors: PatientDoctorsRepository,
    private readonly items: MedicalItemsRepository,
    private readonly consents: PatientConsentsRepository,
    private readonly access: PatientAccessService,
    private readonly clinics: ClinicsService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly dataSource: DataSource,
  ) {}

  async list(
    user: AuthUser,
    query: ListQueryDto,
  ): Promise<[PatientRow[], number]> {
    const scope = await this.access.scopeOf(user);
    const [rows, total] = await this.patients.listVisible(
      scope,
      query,
      // Finding someone by a phone would tell whose it is.
      user.permissions.includes('patients.viewContact')
        ? listWithPhones
        : patientList,
    );
    return [rows.map((patient) => rowOf(scope, patient)), total];
  }

  async open(user: AuthUser, id: string): Promise<PatientDetails> {
    const patient = await this.access.open(user, id, { action: 'opened' });
    return this.detailsOf(user, patient);
  }

  async create(
    user: AuthUser,
    {
      clinicId = user.clinicId!,
      isNewPerson = false,
      ...data
    }: PatientData & { clinicId?: string; isNewPerson?: boolean },
  ): Promise<PatientDetails> {
    const scope = await this.access.scopeOf(user);
    if (!scope.placesToAdd.includes(clinicId)) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    await this.clinics.assertOpen(clinicId);
    assertValid(data);
    const { mainClinicId } = scope;
    // Someone who sees only the patients they follow would lose this one at once.
    const follows =
      scope.places.length === 0 ||
      (await this.specializations.isDoctor(mainClinicId, user.id));
    const patient = await this.dataSource.transaction(async (manager) => {
      // First: it makes two people who add the same patient wait for each other.
      const fileNumber = await this.clinics.nextPatientNumber(
        manager,
        mainClinicId,
      );
      await this.assertNoTwin(manager, scope, data, isNewPerson);
      const added = await this.patients.insertWith(manager, {
        ...data,
        clinicId,
        mainClinicId,
        firstClinicId: clinicId,
        fileNumber,
      });
      if (follows) {
        await this.doctors.insertFor(manager, added, { userId: user.id });
      }
      await this.access.log(manager, user, added, {
        action: 'created',
        toClinicId: clinicId,
      });
      return added;
    });
    return this.detailsOf(user, await this.access.find(scope, patient.id));
  }

  async update(
    user: AuthUser,
    id: string,
    changes: Partial<PatientData>,
  ): Promise<PatientDetails> {
    if (
      !user.permissions.includes('patients.viewContact') &&
      contactFields.some((key) => changes[key] !== undefined)
    ) {
      throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    }
    await this.access.change(user, id, async (manager, patient) => {
      const fields = (Object.keys(changes) as (keyof PatientData)[]).filter(
        (key) => changes[key] !== undefined && changes[key] !== patient[key],
      );
      if (fields.length === 0) return [null, null];
      assertValid({
        ...patient,
        ...Object.fromEntries(fields.map((key) => [key, changes[key]])),
      });
      await this.patients.updateWith(manager, patient, changes);
      return [null, { action: 'updated', fields }];
    });
    return this.get(user, id);
  }

  async setArchived(
    user: AuthUser,
    id: string,
    archived: boolean,
  ): Promise<void> {
    await this.access.change(
      user,
      id,
      async (manager, patient) => {
        if (Boolean(patient.archivedAt) === archived) return [null, null];
        if (patient.mergedIntoId) {
          throw new AppException(HttpStatus.CONFLICT, 'PATIENT_MERGED');
        }
        await this.patients.updateWith(manager, patient, {
          archivedAt: archived ? new Date() : null,
        });
        return [null, { action: archived ? 'archived' : 'restored' }];
      },
      { archived: true },
    );
  }

  /** After a change, which is logged by itself. */
  async get(user: AuthUser, id: string): Promise<PatientDetails> {
    return this.detailsOf(user, await this.access.open(user, id));
  }

  private async detailsOf(
    user: AuthUser,
    patient: Patient,
  ): Promise<PatientDetails> {
    const scope = await this.access.scopeOf(user);
    const items = user.permissions.includes('medicalHistory.view')
      ? await this.items.findOf(patient, { createdAt: 'ASC', id: 'ASC' })
      : null;
    return {
      ...rowOf(scope, patient),
      hasConsent: await this.consents.hasValid(patient),
      canChange:
        !patient.archivedAt && (await this.access.canChange(scope, patient)),
      alerts:
        items?.filter((item) => item.isImportant && isActive(item)) ?? null,
    };
  }

  /** Phones repeat, so it is the same name with the same phone. */
  private async assertNoTwin(
    manager: EntityManager,
    scope: PatientScope,
    data: PatientData,
    isNewPerson: boolean,
  ): Promise<void> {
    const seesPlaces = scope.places.length > 0;
    const twins = await this.patients.findTwins(
      manager,
      scope.mainClinicId,
      data.name,
      phones.map((key) => data[key]).filter((phone) => phone != null),
    );
    let elsewhere = false;
    for (const twin of twins) {
      if (await this.patients.findVisible(scope, twin.id, manager)) {
        if (isNewPerson) continue;
        throw new AppException(HttpStatus.CONFLICT, 'POSSIBLE_DUPLICATE', {
          number: twin.fileNumber,
        });
      }
      // An archived one cannot be transferred, so the reply would lead nowhere.
      if (!seesPlaces || !twin.archivedAt) elsewhere = true;
    }
    if (!elsewhere) return;
    // A doctor cannot open the other file to compare, so cannot confirm either.
    if (!seesPlaces) {
      throw new AppException(HttpStatus.CONFLICT, 'PATIENT_ALREADY_REGISTERED');
    }
    if (!isNewPerson) {
      throw new AppException(HttpStatus.CONFLICT, 'PATIENT_IN_ANOTHER_BRANCH');
    }
  }
}

export const rowOf = (scope: PatientScope, patient: Patient): PatientRow => ({
  patient,
  place: scope.family.find(({ id }) => id === patient.clinicId)!,
});

export function assertValid(data: PatientData): void {
  assertNotFuture(data.birthDate);
  if (
    isYounger(data.birthDate, 18) &&
    !(data.guardianName && data.guardianRelation && data.guardianPhone)
  ) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'GUARDIAN_REQUIRED');
  }
  if (!data.phone && !data.guardianPhone) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'PATIENT_PHONE_REQUIRED');
  }
}
