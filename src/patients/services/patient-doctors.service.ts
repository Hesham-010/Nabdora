import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { AppException } from '../../errors/app.exception.js';
import { onConstraint } from '../../errors/on-constraint.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import type { User } from '../../users/user.entity.js';
import { UsersService } from '../../users/services/users.service.js';
import type { Patient, PatientDoctor } from '../patient.entities.js';
import { PatientDoctorsRepository } from '../patient-records.repositories.js';
import { PatientAccessService } from './patient-access.service.js';

export interface FollowingDoctor {
  period: PatientDoctor;
  doctor: User | undefined;
}

/** Who follows a patient. Without `patients.viewAll`, a doctor sees these patients only. */
@Injectable()
export class PatientDoctorsService {
  constructor(
    private readonly doctors: PatientDoctorsRepository,
    private readonly access: PatientAccessService,
    private readonly clinics: ClinicsService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly users: UsersService,
  ) {}

  async list(user: AuthUser, id: string): Promise<FollowingDoctor[]> {
    return this.doctorsOf(await this.access.open(user, id));
  }

  /** The current ones first. The caller checks that whoever asks may see the patient. */
  async doctorsOf(patient: Patient): Promise<FollowingDoctor[]> {
    const periods = await this.doctors.findOf(patient, {
      endedAt: { direction: 'DESC', nulls: 'FIRST' },
      startedAt: 'ASC',
    });
    const staff = await this.access.staffOf(
      patient.mainClinicId,
      periods.map(({ userId }) => userId),
    );
    return periods.map((period) => ({
      period,
      doctor: staff.get(period.userId),
    }));
  }

  async add(user: AuthUser, id: string, doctorId: string): Promise<void> {
    const [mainClinicId] = user.roleClinicIds;
    const active = await this.users.findActive(
      await this.clinics.familyIds(mainClinicId),
      [doctorId],
    );
    if (
      active.length === 0 ||
      !(await this.specializations.isDoctor(mainClinicId, doctorId))
    ) {
      throw new AppException(HttpStatus.CONFLICT, 'NOT_A_DOCTOR');
    }
    await this.access
      .change(user, id, async (manager, patient) => {
        // One who follows only for a booking stays after it.
        if (!(await this.doctors.keepFollowing(manager, patient, doctorId))) {
          await this.doctors.insertFor(manager, patient, { userId: doctorId });
        }
        return [null, { action: 'doctorAdded', targetId: doctorId }];
      })
      .catch(
        onConstraint({ patient_doctors_current: 'DOCTOR_ALREADY_FOLLOWS' }),
      );
  }

  /** The doctor keeps reading the file, and changes nothing in it. */
  end(user: AuthUser, id: string, doctorId: string): Promise<void> {
    return this.access.change(user, id, async (manager, patient) => {
      assertFound(await this.doctors.end(manager, patient, doctorId));
      return [undefined, { action: 'doctorEnded', targetId: doctorId }];
    });
  }

  /** For one added by mistake: the file closes to them. */
  remove(user: AuthUser, id: string, doctorId: string): Promise<void> {
    return this.access.change(user, id, async (manager, patient) => {
      assertFound(await this.doctors.removeDoctor(manager, patient, doctorId));
      return [undefined, { action: 'doctorRemoved', targetId: doctorId }];
    });
  }
}

function assertFound(changed: boolean): void {
  if (!changed) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
}
