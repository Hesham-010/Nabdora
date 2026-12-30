import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AuthPatient } from '../../auth/principals.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import type { Patient } from '../../patients/patient.entities.js';
import {
  type BookedPerson,
  PatientBookingsService,
} from '../../patients/services/patient-bookings.service.js';
import { ServicesService } from '../../services/services/services.service.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import { addDays, type Day, today } from '../../time/cairo-time.js';
import type { Appointment, BookingRules } from '../appointment.entities.js';
import { AppointmentsRepository } from '../appointments.repository.js';
import { RecordDetailsService } from '../../visits/services/record-details.service.js';
import {
  type MyVisit,
  VisitsService,
} from '../../visits/services/visits.service.js';
import { AppointmentNotifierService } from './appointment-notifier.service.js';
import { remindedAtFor } from './appointment-reminders.service.js';
import {
  type AppointmentDetails,
  assertStatus,
} from './appointments.service.js';
import {
  AvailabilityService,
  type FreeDays,
  type SlotSearch,
} from './availability.service.js';
import { BookingSettingsService } from './booking-settings.service.js';

/** Of one account in one clinic, booked on the website. */
export const MAX_COMING = 3;
const HOUR = 60 * 60 * 1000;

export const myAppointmentList: ListConfig = {
  alias: 'appointment',
  filters: {
    from: { column: 'appointment.startsAt', op: 'gte' },
    before: { column: 'appointment.startsAt', op: 'lt' },
  },
  search: [],
  sort: { startsAt: 'appointment.startsAt' },
  defaultSort: '-startsAt',
};

export interface OnlineBooking extends Pick<
  Appointment,
  'clinicId' | 'clinicSpecializationId' | 'doctorId' | 'startsAt'
> {
  serviceId?: string;
  reason?: string;
  person: BookedPerson;
}

export interface MyAppointment {
  details: AppointmentDetails;
  canCancel: boolean;
  /** A follow-up keeps the time the doctor chose. */
  canChange: boolean;
}

/** What a patient does on the website, within the rules of the clinic. */
@Injectable()
export class MyAppointmentsService {
  constructor(
    private readonly appointments: AppointmentsRepository,
    private readonly availability: AvailabilityService,
    private readonly settings: BookingSettingsService,
    private readonly details: RecordDetailsService,
    private readonly notifier: AppointmentNotifierService,
    private readonly patients: PatientBookingsService,
    private readonly clinics: ClinicsService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly services: ServicesService,
    private readonly visits: VisitsService,
    private readonly dataSource: DataSource,
  ) {}

  /** For any visitor. Only what is free: a taken time disappears without a word about whose it is. */
  async search({
    clinicId,
    ...search
  }: Omit<SlotSearch, 'mainClinicId' | 'placeIds' | 'after'> & {
    clinicId: string;
  }): Promise<FreeDays & { places: Clinic[]; isOnline: boolean }> {
    const { mainClinicId, places } = await this.clinics.openPlacesOf(clinicId);
    await this.assertVisible(mainClinicId, search.clinicSpecializationId);
    const rules = await this.settings.rulesOf(mainClinicId);
    if (!rules.isOnline) {
      return { places, isOnline: false, days: [], doctors: new Map() };
    }
    const { after, lastDay } = limitsOf(rules);
    const free = await this.availability.search({
      ...search,
      after,
      mainClinicId,
      placeIds: places.map(({ id }) => id),
    });
    return {
      ...free,
      places,
      isOnline: true,
      days: free.days.filter(({ day }) => day <= lastDay),
    };
  }

  async list(
    account: AuthPatient,
    query: ListQueryDto,
  ): Promise<[MyAppointment[], number]> {
    const patients = await this.patients.linkedTo(account.id);
    if (patients.length === 0) return [[], 0];
    const families = await Promise.all(
      [...new Set(patients.map((patient) => patient.mainClinicId))].map((id) =>
        this.clinics.familyIds(id),
      ),
    );
    const [rows, total] = await this.appointments.listOf(
      families.flat(),
      patients.map(({ id }) => id),
      query,
      myAppointmentList,
    );
    return [await this.withRights(rows), total];
  }

  /** Confirmed at once (owner's decision), and always an exam: the doctor sets the follow-ups. */
  async book(
    account: AuthPatient,
    { person, serviceId, reason, ...request }: OnlineBooking,
  ): Promise<MyAppointment> {
    const { clinicId, clinicSpecializationId, doctorId } = request;
    const { mainClinicId, timing } = await this.takeSlot(request);
    if (serviceId) {
      await this.services.assertAvailable(
        mainClinicId,
        clinicSpecializationId,
        serviceId,
        { onWebsite: true },
      );
    }
    const added = await this.dataSource.transaction(async (manager) => {
      // Before the count and the file: one account's bookings go one by one.
      await this.appointments.lockFor(manager, account.id);
      if (
        (await this.appointments.countComing(
          manager,
          mainClinicId,
          account.id,
        )) >= MAX_COMING
      ) {
        throw new AppException(HttpStatus.CONFLICT, 'TOO_MANY_APPOINTMENTS', {
          max: MAX_COMING,
        });
      }
      const patient = await this.patients.fileFor(
        manager,
        account,
        { clinicId, mainClinicId },
        person,
      );
      await this.assertNoOther(manager, patient, doctorId);
      await this.appointments.lockFor(manager, doctorId);
      const row = await this.appointments.insertWith(manager, {
        ...request,
        ...timing,
        mainClinicId,
        patientId: patient.id,
        patientClinicId: patient.clinicId,
        serviceId: serviceId ?? null,
        type: 'exam',
        reason: reason ?? null,
        bookedByAccountId: account.id,
        remindedAt: remindedAtFor(timing.startsAt),
      });
      await this.patients.follow(manager, patient, doctorId);
      await this.patients.log(manager, account, patient, {
        action: 'appointmentBooked',
        targetId: row.id,
      });
      return row;
    });
    await this.notifier.tellPatient('appointmentBooked', added);
    await this.notifier.tellStaff('onlineBooked', added);
    return this.get(account, added.id);
  }

  /** Another time in the same place, with the same doctor or another. */
  async change(
    account: AuthPatient,
    id: string,
    { startsAt, doctorId }: { startsAt: Date; doctorId?: string },
  ): Promise<MyAppointment> {
    const old = await this.find(account, id);
    if (old.type === 'followUp') {
      throw new AppException(HttpStatus.CONFLICT, 'FOLLOW_UP_FIXED');
    }
    const request = {
      clinicId: old.clinicId,
      clinicSpecializationId: old.clinicSpecializationId,
      doctorId: doctorId ?? old.doctorId,
      startsAt,
    };
    const rules = await this.settings.rulesOf(old.mainClinicId);
    assertChangeable(old, rules);
    const { timing } = await this.takeSlot(request);
    const changed = await this.withLock(
      old,
      rules,
      async (manager, row, patient) => {
        if (doctorId && doctorId !== row.doctorId) {
          await this.assertNoOther(manager, patient, doctorId, id);
        }
        await this.appointments.lockFor(manager, request.doctorId);
        const next = {
          ...timing,
          doctorId: request.doctorId,
          remindedAt: remindedAtFor(startsAt),
        };
        await this.appointments.updateWith(manager, row, next);
        if (request.doctorId !== row.doctorId) {
          await this.patients.release(manager, patient, row.doctorId);
          await this.patients.follow(manager, patient, request.doctorId);
        }
        await this.patients.log(manager, account, patient, {
          action: 'appointmentChanged',
          targetId: id,
        });
        return { ...row, ...next };
      },
    );
    await this.notifier.tellPatient('appointmentChanged', changed);
    await this.notifier.tellStaff('onlineChanged', changed);
    return this.get(account, id);
  }

  async cancel(account: AuthPatient, id: string): Promise<void> {
    const old = await this.find(account, id);
    const cancelled = await this.withLock(
      old,
      await this.settings.rulesOf(old.mainClinicId),
      async (manager, row, patient) => {
        await this.appointments.updateWith(manager, row, {
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelledByAccountId: account.id,
          isPatientCancel: true,
        });
        await this.patients.release(manager, patient, row.doctorId);
        await this.patients.log(manager, account, patient, {
          action: 'appointmentCancelled',
          targetId: id,
        });
        return row;
      },
    );
    await this.notifier.tellStaff('onlineCancelled', cancelled);
  }

  /** The closed visits of a file, each with the coming follow-up that its doctor chose. */
  async listVisits(
    account: AuthPatient,
    patientId: string,
    query: ListQueryDto,
  ): Promise<[(MyVisit & { next: Appointment | null })[], number]> {
    const [visits, total] = await this.visits.listMine(
      account,
      patientId,
      query,
    );
    if (visits.length === 0) return [[], total];
    const followUps = await this.appointments.findFollowUpsOf(
      visits[0].row.mainClinicId,
      visits.map(({ row }) => row.id),
    );
    return [
      visits.map((visit) => ({
        ...visit,
        next:
          followUps.find((one) => one.followUpOfVisitId === visit.row.id) ??
          null,
      })),
      total,
    ];
  }

  private async takeSlot(
    request: Pick<
      OnlineBooking,
      'clinicId' | 'clinicSpecializationId' | 'doctorId' | 'startsAt'
    >,
  ) {
    const { mainClinicId } = await this.clinics.openPlacesOf(request.clinicId);
    const rules = await this.settings.rulesOf(mainClinicId);
    if (!rules.isOnline) {
      throw new AppException(HttpStatus.CONFLICT, 'ONLINE_BOOKING_OFF');
    }
    await this.assertVisible(mainClinicId, request.clinicSpecializationId);
    const timing = await this.availability.takeSlot(
      { ...request, mainClinicId },
      limitsOf(rules),
    );
    return { mainClinicId, timing };
  }

  /** The patient first and then the appointment, as the staff's changes do. */
  private withLock<T>(
    { mainClinicId, patientId, id }: Appointment,
    rules: BookingRules,
    write: (
      manager: EntityManager,
      row: Appointment,
      patient: Patient,
    ) => Promise<T>,
  ): Promise<T> {
    return this.dataSource.transaction(async (manager) => {
      const patient = await this.patients.lock(
        manager,
        mainClinicId,
        patientId,
      );
      const row = await this.appointments.findOneOf([patientId], id, manager);
      if (!row) {
        throw new AppException(HttpStatus.CONFLICT, 'APPOINTMENT_CLOSED');
      }
      assertChangeable(row, rules);
      return write(manager, row, patient);
    });
  }

  private async assertVisible(
    mainClinicId: string,
    clinicSpecializationId: string,
  ): Promise<void> {
    const visible = await this.specializations.visibleIdsOf(mainClinicId);
    if (!visible.includes(clinicSpecializationId)) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
  }

  private async assertNoOther(
    manager: EntityManager,
    patient: Patient,
    doctorId: string,
    exceptId?: string,
  ): Promise<void> {
    if (
      await this.appointments.hasComing(manager, patient.id, doctorId, exceptId)
    ) {
      throw new AppException(HttpStatus.CONFLICT, 'ALREADY_BOOKED_WITH_DOCTOR');
    }
  }

  private async find(account: AuthPatient, id: string): Promise<Appointment> {
    const patients = await this.patients.linkedTo(account.id);
    const row = await this.appointments.findOneOf(
      patients.map((patient) => patient.id),
      id,
    );
    if (!row) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return row;
  }

  private async get(account: AuthPatient, id: string): Promise<MyAppointment> {
    return (await this.withRights([await this.find(account, id)]))[0];
  }

  private async withRights(rows: Appointment[]): Promise<MyAppointment[]> {
    const rules = new Map<string, BookingRules>();
    for (const { mainClinicId } of rows) {
      if (!rules.has(mainClinicId)) {
        rules.set(mainClinicId, await this.settings.rulesOf(mainClinicId));
      }
    }
    return (await this.details.of(rows)).map((details) => {
      const { row: appointment } = details;
      const rule = rules.get(appointment.mainClinicId)!;
      const canCancel =
        appointment.status === 'booked' && isInTime(appointment, rule);
      return {
        details,
        canCancel,
        canChange: canCancel && rule.isOnline && appointment.type === 'exam',
      };
    });
  }
}

function assertChangeable(row: Appointment, rules: BookingRules): void {
  assertStatus(row, 'booked');
  if (!isInTime(row, rules)) {
    throw new AppException(HttpStatus.CONFLICT, 'TOO_LATE_TO_CHANGE');
  }
}

/** What the website may book now. */
const limitsOf = (rules: BookingRules): { after: Date; lastDay: Day } => ({
  after: new Date(Date.now() + rules.minNoticeHours * HOUR),
  lastDay: addDays(today(), rules.maxDaysAhead),
});

const isInTime = ({ startsAt }: Appointment, rules: BookingRules): boolean =>
  startsAt.getTime() - Date.now() > rules.changeUntilHours * HOUR;
