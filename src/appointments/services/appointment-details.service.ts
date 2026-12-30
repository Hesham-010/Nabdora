import { Injectable } from '@nestjs/common';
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
import type { Appointment } from '../appointment.entities.js';

/** An appointment with the names a screen shows. */
export interface AppointmentDetails {
  appointment: Appointment;
  mainClinic: Clinic;
  place: Clinic;
  patient: Patient;
  doctor: User;
  specialization: Specialization;
  service: ClinicService | null;
  /** Null when the patient booked it, on the website. */
  bookedBy: User | null;
}

const unique = (ids: (string | null)[]) => [
  ...new Set(ids.filter((id) => id !== null)),
];

@Injectable()
export class AppointmentDetailsService {
  constructor(
    private readonly clinics: ClinicsService,
    private readonly users: UsersService,
    private readonly patients: PatientBookingsService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly services: ServicesService,
  ) {}

  /** In the order they came. The caller checks that whoever asks may see them. */
  async of(appointments: Appointment[]): Promise<AppointmentDetails[]> {
    const details = new Map<string, AppointmentDetails>();
    for (const mainClinicId of unique(
      appointments.map((row) => row.mainClinicId),
    )) {
      const rows = appointments.filter(
        (row) => row.mainClinicId === mainClinicId,
      );
      for (const one of await this.ofClinic(mainClinicId, rows)) {
        details.set(one.appointment.id, one);
      }
    }
    return appointments.map(({ id }) => details.get(id)!);
  }

  private async ofClinic(
    mainClinicId: string,
    rows: Appointment[],
  ): Promise<AppointmentDetails[]> {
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
    const byId = <T extends { id: string }>(list: T[], id: string | null) =>
      list.find((one) => one.id === id);
    return rows.map((appointment) => ({
      appointment,
      mainClinic: byId(family, mainClinicId)!,
      place: byId(family, appointment.clinicId)!,
      patient: patients.get(appointment.patientId)!,
      doctor: byId(staff, appointment.doctorId)!,
      specialization: specializations.get(appointment.clinicSpecializationId)!,
      service: byId(services, appointment.serviceId) ?? null,
      bookedBy: byId(staff, appointment.bookedBy) ?? null,
    }));
  }
}
