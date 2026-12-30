import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { AppException } from '../../errors/app.exception.js';
import type { User } from '../../users/user.entity.js';
import { UsersService } from '../../users/services/users.service.js';
import { type PatientScope, scopeOf } from '../patient-scope.js';
import type { Patient, PatientActivity } from '../patient.entities.js';
import {
  PatientActivityRepository,
  PatientDoctorsRepository,
} from '../patient-records.repositories.js';
import { PatientsRepository } from '../patients.repository.js';

export type NewActivity = Pick<PatientActivity, 'action'> &
  Partial<
    Pick<PatientActivity, 'fields' | 'targetId' | 'fromClinicId' | 'toClinicId'>
  >;

/** What a write reports, for the log. Null when it changed nothing. */
export type Written<T> = [result: T, activity: NewActivity | null];

/**
 * The only way to reach a patient, and everything in their file, from the
 * dashboard. It decides who sees whom, and logs who did what.
 */
@Injectable()
export class PatientAccessService {
  constructor(
    private readonly patients: PatientsRepository,
    private readonly doctors: PatientDoctorsRepository,
    private readonly activity: PatientActivityRepository,
    private readonly clinics: ClinicsService,
    private readonly users: UsersService,
    private readonly dataSource: DataSource,
  ) {}

  async scopeOf(user: AuthUser): Promise<PatientScope> {
    return scopeOf(user, await this.clinics.familyOf(user.roleClinicIds[0]));
  }

  /** A patient the user may see. Anyone else answers as if they do not exist. */
  async find(scope: PatientScope, id: string): Promise<Patient> {
    return found(await this.patients.findVisible(scope, id));
  }

  /** `find()`, for whoever opens something of the file: it is logged. */
  async open(
    user: AuthUser,
    id: string,
    activity?: NewActivity,
  ): Promise<Patient> {
    const patient = await this.find(await this.scopeOf(user), id);
    if (activity) {
      await this.activity.add(patient, { ...activity, userId: user.id });
    }
    return patient;
  }

  /** A doctor who followed the patient before reads the file and changes nothing. */
  async canChange(
    scope: PatientScope,
    patient: Patient,
    manager?: EntityManager,
  ): Promise<boolean> {
    return (
      scope.places.includes(patient.clinicId) ||
      this.doctors.isCurrent(patient, scope.userId, manager)
    );
  }

  /**
   * Runs `write` and its line in the log in one transaction. Two changes to one
   * patient wait for each other. `write` uses the manager only: a second
   * connection from inside could wait for ever.
   */
  async change<T>(
    user: AuthUser,
    id: string,
    write: (
      manager: EntityManager,
      patient: Patient,
      scope: PatientScope,
    ) => Promise<Written<T>>,
    { archived = false } = {},
  ): Promise<T> {
    const scope = await this.scopeOf(user);
    return this.dataSource.transaction(async (manager) => {
      const patient = found(
        await this.patients.findVisible(scope, id, manager),
      );
      await this.assertChangeable(scope, patient, manager);
      if (!archived) assertActive(patient);
      const [result, activity] = await write(manager, patient, scope);
      if (activity) await this.log(manager, user, patient, activity);
      return result;
    });
  }

  /** `change()` without the change: before a slow step, such as an upload. */
  async assertCanChange(user: AuthUser, id: string): Promise<Patient> {
    const scope = await this.scopeOf(user);
    const patient = await this.find(scope, id);
    await this.assertChangeable(scope, patient);
    assertActive(patient);
    return patient;
  }

  async assertChangeable(
    scope: PatientScope,
    patient: Patient,
    manager?: EntityManager,
  ): Promise<void> {
    if (!(await this.canChange(scope, patient, manager))) {
      throw new AppException(HttpStatus.FORBIDDEN, 'PATIENT_READ_ONLY');
    }
  }

  async log(
    manager: EntityManager | undefined,
    user: AuthUser,
    patient: Patient,
    activity: NewActivity,
  ): Promise<void> {
    await this.activity.add(patient, { ...activity, userId: user.id }, manager);
  }

  /** The staff in old records, by id, the disabled ones too. */
  async staffOf(
    mainClinicId: string,
    ids: (string | null)[],
  ): Promise<Map<string | null, User>> {
    const wanted = [...new Set(ids.filter((id) => id !== null))];
    if (wanted.length === 0) return new Map();
    const family = await this.clinics.familyIds(mainClinicId);
    const users = await this.users.findAll(family, wanted);
    return new Map(users.map((user) => [user.id, user]));
  }
}

function found(patient: Patient | null): Patient {
  if (!patient) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
  return patient;
}

export function assertActive(patient: Patient): void {
  if (patient.archivedAt) {
    throw new AppException(HttpStatus.CONFLICT, 'PATIENT_ARCHIVED');
  }
}
