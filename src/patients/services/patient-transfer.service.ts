import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { AppException } from '../../errors/app.exception.js';
import { UsersService } from '../../users/services/users.service.js';
import { PatientDoctorsRepository } from '../patient-records.repositories.js';
import { PatientsRepository } from '../patients.repository.js';
import {
  assertActive,
  PatientAccessService,
} from './patient-access.service.js';
import { type PatientRow, rowOf } from './patients.service.js';

/** Moves a patient with the whole file to another place of the clinic. */
@Injectable()
export class PatientTransferService {
  constructor(
    private readonly patients: PatientsRepository,
    private readonly doctors: PatientDoctorsRepository,
    private readonly access: PatientAccessService,
    private readonly clinics: ClinicsService,
    private readonly users: UsersService,
    private readonly dataSource: DataSource,
  ) {}

  /** The new place does not see the patient yet, so this is by the whole number only, and it is logged. */
  async lookUp(
    user: AuthUser,
    by: { phone?: string; fileNumber?: number },
  ): Promise<PatientRow[]> {
    const scope = await this.access.scopeOf(user);
    const found = await this.patients.lookUp(scope.mainClinicId, by);
    for (const patient of found) {
      await this.access.log(undefined, user, patient, { action: 'lookedUp' });
    }
    return found.map((patient) => rowOf(scope, patient));
  }

  async transfer(
    user: AuthUser,
    id: string,
    clinicId: string,
  ): Promise<PatientRow> {
    const scope = await this.access.scopeOf(user);
    if (!scope.placesToMove.includes(clinicId)) {
      throw scope.family.some((place) => place.id === clinicId)
        ? new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN')
        : new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    await this.clinics.assertOpen(clinicId);
    return this.dataSource.transaction(async (manager) => {
      const patient = await this.patients.lock(manager, scope.mainClinicId, id);
      if (!patient) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
      assertActive(patient);
      const { clinicId: from } = patient;
      if (from === clinicId) {
        throw new AppException(HttpStatus.CONFLICT, 'PATIENT_ALREADY_HERE');
      }
      await this.patients.updateWith(manager, patient, { clinicId });

      const following = (
        await this.doctors.findOf(patient, {}, manager)
      ).filter(({ endedAt }) => !endedAt);
      const staff = await this.users.findAll(
        [from],
        following.map(({ userId }) => userId),
        manager,
      );
      for (const doctor of staff) {
        await this.doctors.end(manager, patient, doctor.id);
      }
      await this.access.log(manager, user, patient, {
        action: 'transferred',
        fromClinicId: from,
        toClinicId: clinicId,
      });
      return rowOf(scope, { ...patient, clinicId });
    });
  }
}
