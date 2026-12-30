import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { Patient } from '../../patients/patient.entities.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import type { ClinicService } from '../../services/clinic-service.entity.js';
import { ServicesService } from '../../services/services/services.service.js';
import type { Specialization } from '../../specializations/specialization.entities.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import type { User } from '../../users/user.entity.js';
import { UsersService } from '../../users/services/users.service.js';
import { type ScheduleScope, scopeOf } from '../schedule-scope.js';

/** An appointment or a visit. */
interface DayRecord {
  id: string;
  clinicId: string;
  mainClinicId: string;
  patientId: string;
  doctorId: string;
  clinicSpecializationId: string;
  serviceId?: string | null;
  bookedBy?: string | null;
}

/** A record with the names a screen shows. */
export interface RecordDetails<T> {
  row: T;
  mainClinic: Clinic;
  place: Clinic;
  patient: Patient;
  doctor: User;
  specialization: Specialization;
  service: ClinicService | null;
  /** Null when the patient booked it, on the website. */
  bookedBy: User | null;
}

const unique = (ids: (string | null | undefined)[]) => [
  ...new Set(ids.filter((id) => typeof id === 'string')),
];

/** What appointments and visits share: who sees them, and the names on them. */
@Injectable()
export class RecordDetailsService {
  constructor(
    private readonly clinics: ClinicsService,
    private readonly users: UsersService,
    private readonly patients: PatientBookingsService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly services: ServicesService,
  ) {}

  async scopeOf(user: AuthUser): Promise<ScheduleScope> {
    return scopeOf(user, await this.clinics.familyOf(user.roleClinicIds[0]));
  }

  /** In the order they came. The caller checks that whoever asks may see them. */
  async of<T extends DayRecord>(rows: T[]): Promise<RecordDetails<T>[]> {
    const details = new Map<string, RecordDetails<T>>();
    for (const mainClinicId of unique(rows.map((row) => row.mainClinicId))) {
      const own = rows.filter((row) => row.mainClinicId === mainClinicId);
      for (const one of await this.ofClinic(mainClinicId, own)) {
        details.set(one.row.id, one);
      }
    }
    return rows.map(({ id }) => details.get(id)!);
  }

  private async ofClinic<T extends DayRecord>(
    mainClinicId: string,
    rows: T[],
  ): Promise<RecordDetails<T>[]> {
    const family = await this.clinics.familyOf(mainClinicId);
    const [staff, patients, specializations, services] = await Promise.all([
      this.users.findAll(
        family.map(({ id }) => id),
        unique(rows.flatMap((row) => [row.doctorId, row.bookedBy])),
      ),
      this.patients.findAll(
        mainClinicId,
        unique(rows.map((row) => row.patientId)),
      ),
      this.specializations.namesOf(
        mainClinicId,
        unique(rows.map((row) => row.clinicSpecializationId)),
      ),
      this.services.findAll(
        mainClinicId,
        unique(rows.map((row) => row.serviceId)),
      ),
    ]);
    const byId = <R extends { id: string }>(
      list: R[],
      id: string | null | undefined,
    ) => list.find((one) => one.id === id);
    return rows.map((row) => ({
      row,
      mainClinic: byId(family, mainClinicId)!,
      place: byId(family, row.clinicId)!,
      patient: patients.get(row.patientId)!,
      doctor: byId(staff, row.doctorId)!,
      specialization: specializations.get(row.clinicSpecializationId)!,
      service: byId(services, row.serviceId) ?? null,
      bookedBy: byId(staff, row.bookedBy) ?? null,
    }));
  }
}
