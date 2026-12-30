import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import type { Patient } from '../../patients/patient.entities.js';
import { PatientAccessService } from '../../patients/services/patient-access.service.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { ServicesService } from '../../services/services/services.service.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import { dayOf, today } from '../../time/cairo-time.js';
import type { Appointment } from '../appointment.entities.js';
import { type AppointmentScope, scopeOf } from '../appointment-scope.js';
import { AppointmentsRepository } from '../appointments.repository.js';
import {
  type AppointmentDetails,
  AppointmentDetailsService,
} from './appointment-details.service.js';
import { AppointmentNotifierService } from './appointment-notifier.service.js';
import { remindedAtFor } from './appointment-reminders.service.js';
import {
  AvailabilityService,
  type FreeDays,
  type SlotSearch,
} from './availability.service.js';

export const appointmentList: ListConfig = {
  alias: 'appointment',
  filters: {
    clinicId: { column: 'appointment.clinicId', op: 'eq' },
    doctorId: { column: 'appointment.doctorId', op: 'eq' },
    clinicSpecializationId: {
      column: 'appointment.clinicSpecializationId',
      op: 'eq',
    },
    patientId: { column: 'appointment.patientId', op: 'eq' },
    type: { column: 'appointment.type', op: 'eq' },
    status: { column: 'appointment.status', op: 'in' },
    /** The day of the doctor's shift. */
    day: { column: 'appointment.workDay', op: 'eq' },
    from: { column: 'appointment.startsAt', op: 'gte' },
    before: { column: 'appointment.startsAt', op: 'lt' },
  },
  search: [],
  sort: { startsAt: 'appointment.startsAt' },
  defaultSort: 'startsAt',
};

/** How the staff choose a time. */
interface Choice {
  minutes?: number;
  /** After OUTSIDE_DOCTOR_HOURS: they want it anyway. */
  allowOutsideHours?: boolean;
}

export type NewAppointment = Pick<
  Appointment,
  | 'clinicId'
  | 'clinicSpecializationId'
  | 'doctorId'
  | 'patientId'
  | 'type'
  | 'startsAt'
> &
  Partial<Pick<Appointment, 'serviceId' | 'reason'>> &
  Choice;

export type AppointmentChanges = Partial<
  Pick<Appointment, 'clinicId' | 'doctorId' | 'type' | 'startsAt' | 'serviceId'>
> &
  Choice;

export interface Cancellation {
  reason: string;
  /** The patient asked for it, by phone for example. */
  byPatient?: boolean;
}

/** What the staff do with appointments. One the user may not see answers 404. */
@Injectable()
export class AppointmentsService {
  constructor(
    private readonly appointments: AppointmentsRepository,
    private readonly availability: AvailabilityService,
    private readonly details: AppointmentDetailsService,
    private readonly notifier: AppointmentNotifierService,
    private readonly access: PatientAccessService,
    private readonly patients: PatientBookingsService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly services: ServicesService,
    private readonly clinics: ClinicsService,
    private readonly dataSource: DataSource,
  ) {}

  async scopeOf(user: AuthUser): Promise<AppointmentScope> {
    return scopeOf(user, await this.clinics.familyOf(user.roleClinicIds[0]));
  }

  async list(
    user: AuthUser,
    query: ListQueryDto,
  ): Promise<[AppointmentDetails[], number]> {
    const [rows, total] = await this.appointments.listVisible(
      await this.scopeOf(user),
      query,
      appointmentList,
    );
    return [await this.details.of(rows), total];
  }

  async get(user: AuthUser, id: string): Promise<AppointmentDetails> {
    const row = await this.find(await this.scopeOf(user), id);
    return (await this.details.of([row]))[0];
  }

  /** For whoever is about to book: how often the patient did not come, or cancelled. */
  async missedBy(
    user: AuthUser,
    patientId: string,
  ): Promise<{ noShows: number; cancellations: number }> {
    const patient = await this.access.open(user, patientId);
    return this.appointments.countMissed(patient.mainClinicId, patient.id);
  }

  async search(
    user: AuthUser,
    {
      clinicId,
      doctorId,
      ...search
    }: Omit<SlotSearch, 'mainClinicId' | 'placeIds'> & { clinicId?: string },
  ): Promise<FreeDays & { places: AppointmentScope['family'] }> {
    const scope = await this.scopeOf(user);
    await this.specializations.find(user, search.clinicSpecializationId);
    // Who does not see the others' appointments books with themselves only.
    const doctor = seesAll(user) ? doctorId : (doctorId ?? user.id);
    const places = scope.family.filter(
      ({ id, disabledAt }) =>
        !disabledAt &&
        (!clinicId || id === clinicId) &&
        (doctor === user.id || scope.places.includes(id)),
    );
    if (doctor) assertMayBook(user, scope, clinicId, doctor);
    const free = await this.availability.search({
      ...search,
      doctorId: doctor,
      mainClinicId: scope.mainClinicId,
      placeIds: places.map(({ id }) => id),
    });
    return { ...free, places };
  }

  async book(
    user: AuthUser,
    data: NewAppointment,
  ): Promise<AppointmentDetails> {
    const {
      patientId,
      minutes,
      allowOutsideHours,
      clinicId,
      clinicSpecializationId,
      doctorId,
      serviceId = null,
    } = data;
    const scope = await this.scopeOf(user);
    const { mainClinicId } = scope;
    assertMayBook(user, scope, clinicId, doctorId);
    await this.specializations.find(user, clinicSpecializationId);
    await this.clinics.assertOpen(clinicId);
    if (serviceId) {
      await this.services.assertAvailable(
        mainClinicId,
        clinicSpecializationId,
        serviceId,
      );
    }
    const timing = await this.availability.check(
      { ...data, mainClinicId },
      { minutes, allowOutsideHours },
    );
    const added = await this.access.change(
      user,
      patientId,
      async (manager, patient) => {
        await this.appointments.lockFor(manager, doctorId);
        const row = await this.appointments.insertWith(manager, {
          clinicId,
          mainClinicId,
          patientId,
          patientClinicId: patient.clinicId,
          clinicSpecializationId,
          doctorId,
          serviceId,
          type: data.type,
          reason: data.reason ?? null,
          bookedBy: user.id,
          remindedAt: remindedAtFor(timing.startsAt),
          ...timing,
        });
        await this.patients.follow(manager, patient, doctorId);
        return [row, { action: 'appointmentBooked', targetId: row.id }];
      },
    );
    await this.notifier.tellPatient('appointmentBooked', added);
    return this.fresh(added);
  }

  async change(
    user: AuthUser,
    id: string,
    { minutes, allowOutsideHours, ...changes }: AppointmentChanges,
  ): Promise<AppointmentDetails> {
    const scope = await this.scopeOf(user);
    const old = await this.find(scope, id);
    const next = {
      clinicId: changes.clinicId ?? old.clinicId,
      doctorId: changes.doctorId ?? old.doctorId,
      startsAt: changes.startsAt ?? old.startsAt,
    };
    const moves =
      next.clinicId !== old.clinicId ||
      next.doctorId !== old.doctorId ||
      next.startsAt.getTime() !== old.startsAt.getTime();
    if (changes.serviceId) {
      await this.services.assertAvailable(
        scope.mainClinicId,
        old.clinicSpecializationId,
        changes.serviceId,
      );
    }
    let timing = {};
    if (moves || minutes !== undefined) {
      assertMayBook(user, scope, next.clinicId, next.doctorId);
      await this.clinics.assertOpen(next.clinicId);
      timing = await this.availability.check(
        { ...old, ...next },
        { minutes: minutes ?? minutesOf(old), allowOutsideHours },
      );
    }
    const updated = await this.withLock(
      scope,
      id,
      async (manager, row, patient) => {
        assertStatus(row, 'booked');
        // Someone changed it meanwhile: what was checked is not what is there.
        if (row.updatedAt.getTime() !== old.updatedAt.getTime()) {
          throw new AppException(HttpStatus.CONFLICT, 'APPOINTMENT_CLOSED');
        }
        await this.appointments.lockFor(manager, next.doctorId);
        await this.appointments.updateWith(manager, row, {
          type: changes.type,
          serviceId: changes.serviceId,
          ...next,
          ...timing,
          // The file is where the staff see it now, so the move is not a conflict any more.
          ...(moves && {
            patientClinicId: patient.clinicId,
            remindedAt: remindedAtFor(next.startsAt),
          }),
        });
        if (next.doctorId !== row.doctorId) {
          await this.patients.release(manager, patient, row.doctorId);
          await this.patients.follow(manager, patient, next.doctorId);
        }
        await this.patients.log(manager, user, patient, {
          action: 'appointmentChanged',
          targetId: id,
        });
        return { ...row, ...next };
      },
    );
    if (moves) await this.notifier.tellPatient('appointmentChanged', updated);
    return this.get(user, id);
  }

  async cancel(
    user: AuthUser,
    id: string,
    { reason, byPatient = false }: Cancellation,
  ): Promise<void> {
    const cancelled = await this.withLock(
      await this.scopeOf(user),
      id,
      async (manager, row, patient) => {
        assertStatus(row, 'booked');
        await this.appointments.updateWith(manager, row, {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelledBy: user.id,
          isPatientCancel: byPatient,
          cancelReason: reason,
        });
        await this.patients.release(manager, patient, row.doctorId);
        await this.patients.log(manager, user, patient, {
          action: 'appointmentCancelled',
          targetId: id,
        });
        return row;
      },
    );
    // Nobody needs to hear of one that has passed.
    if (cancelled.startsAt > new Date()) {
      await this.notifier.tellPatient('appointmentCancelled', cancelled);
    }
  }

  /** For a day off. Each on its own: one that changed meanwhile does not stop the others. */
  async cancelMany(
    user: AuthUser,
    ids: string[],
    cancellation: Cancellation,
  ): Promise<{ cancelled: string[]; skipped: string[] }> {
    const cancelled: string[] = [];
    const skipped: string[] = [];
    for (const id of ids) {
      try {
        await this.cancel(user, id, cancellation);
        cancelled.push(id);
      } catch (error) {
        if (!(error instanceof AppException)) throw error;
        skipped.push(id);
      }
    }
    return { cancelled, skipped };
  }

  /** The staff say it, never the system: a patient who came and was not recorded would be blamed. */
  async markNoShow(user: AuthUser, id: string): Promise<void> {
    await this.withLock(
      await this.scopeOf(user),
      id,
      async (manager, row, patient) => {
        assertStatus(row, 'booked');
        if (row.startsAt > new Date()) {
          throw new AppException(
            HttpStatus.CONFLICT,
            'APPOINTMENT_NOT_STARTED',
          );
        }
        await this.appointments.updateWith(manager, row, { status: 'noShow' });
        await this.patients.release(manager, patient, row.doctorId);
        return this.patients.log(manager, user, patient, {
          action: 'appointmentMissed',
          targetId: id,
        });
      },
    );
  }

  /** For a mistake, on the same day. */
  async reopen(user: AuthUser, id: string): Promise<void> {
    await this.withLock(
      await this.scopeOf(user),
      id,
      async (manager, row, patient) => {
        assertStatus(row, 'noShow');
        assertToday(row);
        await this.appointments.lockFor(manager, row.doctorId);
        await this.appointments.updateWith(manager, row, { status: 'booked' });
        await this.patients.follow(manager, patient, row.doctorId);
        return this.patients.log(manager, user, patient, {
          action: 'appointmentReopened',
          targetId: id,
        });
      },
    );
  }

  /** The patient first and then the appointment, as in a booking, so two changes never wait for each other for ever. */
  private async withLock<T>(
    scope: AppointmentScope,
    id: string,
    write: (
      manager: EntityManager,
      row: Appointment,
      patient: Patient,
    ) => Promise<T>,
  ): Promise<T> {
    const { patientId } = await this.find(scope, id);
    return this.dataSource.transaction(async (manager) => {
      const patient = await this.patients.lock(
        manager,
        scope.mainClinicId,
        patientId,
      );
      const row = await this.appointments.findVisible(scope, id, manager);
      // Merged into another file meanwhile.
      if (row?.patientId !== patientId) {
        throw new AppException(HttpStatus.CONFLICT, 'APPOINTMENT_CLOSED');
      }
      return write(manager, row, patient);
    });
  }

  private async find(
    scope: AppointmentScope,
    id: string,
  ): Promise<Appointment> {
    const row = await this.appointments.findVisible(scope, id);
    if (!row) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return row;
  }

  private async fresh(row: Appointment): Promise<AppointmentDetails> {
    return (await this.details.of([row]))[0];
  }
}

const seesAll = (user: AuthUser) =>
  user.permissions.includes('appointments.viewAll');

/** With themselves in any branch, or with any doctor in the places whose appointments they see. */
function assertMayBook(
  user: AuthUser,
  scope: AppointmentScope,
  clinicId: string | undefined,
  doctorId: string,
): void {
  const isOwn = doctorId === user.id;
  if (
    clinicId !== undefined &&
    !scope.family.some(({ id }) => id === clinicId)
  ) {
    throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
  }
  if (isOwn) return;
  if (!seesAll(user)) throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN');
  if (clinicId !== undefined && !scope.places.includes(clinicId)) {
    throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
  }
}

const minutesOf = ({ startsAt, endsAt }: Appointment) =>
  (endsAt.getTime() - startsAt.getTime()) / 60_000;

export function assertStatus(
  { status }: Appointment,
  wanted: Appointment['status'],
): void {
  if (status !== wanted) {
    throw new AppException(HttpStatus.CONFLICT, 'APPOINTMENT_CLOSED');
  }
}

/** Past midnight, both the day of the shift and the day on the clock are today. */
export function assertToday({ workDay, startsAt }: Appointment): void {
  if (![workDay, dayOf(startsAt)].includes(today())) {
    throw new AppException(HttpStatus.CONFLICT, 'APPOINTMENT_NOT_TODAY');
  }
}
