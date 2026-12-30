import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import { DoctorScheduleService } from '../../specializations/services/doctor-schedule.service.js';
import { addDays, today } from '../../time/cairo-time.js';
import type { Appointment } from '../appointment.entities.js';
import { AppointmentsRepository } from '../appointments.repository.js';
import { type DoctorTime, isClosed, shiftAround } from '../slots.js';
import {
  type AppointmentDetails,
  AppointmentDetailsService,
} from './appointment-details.service.js';
import { AppointmentsService } from './appointments.service.js';

export type ConflictReason =
  | 'closed'
  | 'outsideHours'
  | 'doctorLeft'
  | 'placeDisabled'
  | 'patientMoved'
  | 'patientArchived';

export interface Conflict {
  details: AppointmentDetails;
  reasons: ConflictReason[];
}

/**
 * The coming appointments that something changed under since they were booked,
 * such as a day off. None is cancelled by itself: the staff move or cancel them.
 */
@Injectable()
export class AppointmentConflictsService {
  constructor(
    private readonly appointments: AppointmentsRepository,
    private readonly staff: AppointmentsService,
    private readonly details: AppointmentDetailsService,
    private readonly schedule: DoctorScheduleService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly patients: PatientBookingsService,
  ) {}

  // shortcut: reads every coming appointment the user sees, move the rules to SQL when a clinic has tens of thousands.
  async list(
    user: AuthUser,
    query: {
      clinicId?: string;
      doctorId?: string;
      page: number;
      limit: number;
    },
  ): Promise<[Conflict[], number]> {
    const scope = await this.staff.scopeOf(user);
    const { mainClinicId, family } = scope;
    const coming = await this.appointments.findComing(scope, query);
    const placeIds = family.map(({ id }) => id);
    const closures = await this.schedule.closuresFrom(
      placeIds,
      addDays(today(), -1),
    );
    const patients = await this.patients.findAll(mainClinicId, [
      ...new Set(coming.map(({ patientId }) => patientId)),
    ]);
    const working = new Map<string, { ids: string[]; times: DoctorTime[] }>();
    for (const id of new Set(coming.map((row) => row.clinicSpecializationId))) {
      const doctors = await this.specializations.doctorsOf(mainClinicId, id);
      working.set(id, {
        ids: doctors.map((doctor) => doctor.id),
        times: await this.schedule.weekOf(placeIds, id),
      });
    }

    const reasonsOf = (row: Appointment): ConflictReason[] => {
      const { clinicId, doctorId, workDay: day } = row;
      const reasons: ConflictReason[] = [];
      const { ids, times } = working.get(row.clinicSpecializationId)!;
      if (family.find(({ id }) => id === clinicId)?.disabledAt) {
        reasons.push('placeDisabled');
      }
      if (isClosed(closures, { clinicId, doctorId, day })) {
        reasons.push('closed');
      }
      if (!ids.includes(doctorId)) {
        reasons.push('doctorLeft');
      } else if (
        !row.isOutsideHours &&
        !shiftAround(
          times.filter(
            (time) => time.userId === doctorId && time.clinicId === clinicId,
          ),
          row,
        )
      ) {
        reasons.push('outsideHours');
      }
      const patient = patients.get(row.patientId)!;
      if (patient.archivedAt) reasons.push('patientArchived');
      // Booking in one branch with a file in another is allowed: only a move since then counts.
      if (![clinicId, row.patientClinicId].includes(patient.clinicId)) {
        reasons.push('patientMoved');
      }
      return reasons;
    };
    const found = coming
      .map((row) => ({ row, reasons: reasonsOf(row) }))
      .filter(({ reasons }) => reasons.length > 0);
    const start = (query.page - 1) * query.limit;
    const page = found.slice(start, start + query.limit);
    const details = await this.details.of(page.map(({ row }) => row));
    return [
      page.map(({ reasons }, index) => ({ details: details[index], reasons })),
      found.length,
    ];
  }
}
