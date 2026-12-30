import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import type { Patient } from '../../patients/patient.entities.js';
import {
  assertActive,
  PatientAccessService,
} from '../../patients/services/patient-access.service.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import { today } from '../../time/cairo-time.js';
import { assertMayBook } from '../schedule-scope.js';
import type { Visit } from '../visit.entities.js';
import { VisitsRepository } from '../visits.repository.js';
import {
  type RecordDetails,
  RecordDetailsService,
} from './record-details.service.js';

export const queueList: ListConfig = {
  alias: 'visit',
  filters: {
    clinicId: { column: 'visit.clinicId', op: 'eq' },
    doctorId: { column: 'visit.doctorId', op: 'eq' },
    status: { column: 'visit.status', op: 'in' },
  },
  search: [],
  // The repository sorts it.
  sort: { arrivedAt: 'visit.arrivedAt' },
  defaultSort: 'arrivedAt',
};

export type WalkIn = Pick<
  Visit,
  'clinicId' | 'clinicSpecializationId' | 'doctorId' | 'patientId' | 'type'
> &
  Partial<Pick<Visit, 'reason'>>;

/** Who waits today, for whoever runs the day. Nothing the doctor writes passes here. */
@Injectable()
export class QueueService {
  constructor(
    private readonly visits: VisitsRepository,
    private readonly details: RecordDetailsService,
    private readonly access: PatientAccessService,
    private readonly patients: PatientBookingsService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly clinics: ClinicsService,
    private readonly dataSource: DataSource,
  ) {}

  async list(
    user: AuthUser,
    query: ListQueryDto,
  ): Promise<[RecordDetails<Visit>[], number]> {
    const [rows, total] = await this.visits.listQueue(
      await this.details.scopeOf(user),
      query,
      queueList,
    );
    return [await this.details.of(rows), total];
  }

  /** A patient without an appointment. Takes nobody's time: they wait after the booked ones. */
  async walkIn(user: AuthUser, data: WalkIn): Promise<RecordDetails<Visit>> {
    const { clinicId, clinicSpecializationId, doctorId } = data;
    assertMayBook(await this.details.scopeOf(user), clinicId, doctorId);
    await this.specializations.find(user, clinicSpecializationId);
    await this.clinics.assertOpen(clinicId);
    const doctors = await this.specializations.doctorsOf(
      user.roleClinicIds[0],
      clinicSpecializationId,
    );
    if (!doctors.some(({ id }) => id === doctorId)) {
      throw new AppException(HttpStatus.CONFLICT, 'NOT_A_DOCTOR');
    }
    const visit = await this.access.change(
      user,
      data.patientId,
      async (manager, patient) => {
        const added = await this.visits.insertWith(manager, {
          ...data,
          mainClinicId: patient.mainClinicId,
          day: today(),
          arrivedBy: user.id,
        });
        await this.patients.follow(manager, patient, doctorId);
        return [added, { action: 'patientArrived', targetId: added.id }];
      },
    );
    return (await this.details.of([visit]))[0];
  }

  /** For the appointments module, in its transaction: the patient of an appointment came. */
  async arrive(
    manager: EntityManager,
    user: AuthUser,
    patient: Patient,
    data: Pick<
      Visit,
      | 'clinicId'
      | 'clinicSpecializationId'
      | 'doctorId'
      | 'appointmentId'
      | 'bookedAt'
      | 'day'
      | 'type'
      | 'followUpOfId'
      | 'reason'
    >,
  ): Promise<Visit> {
    assertActive(patient);
    const visit = await this.visits.insertWith(manager, {
      ...data,
      patientId: patient.id,
      mainClinicId: patient.mainClinicId,
      arrivedBy: user.id,
    });
    await this.patients.log(manager, user, patient, {
      action: 'patientArrived',
      targetId: visit.id,
    });
    return visit;
  }

  /** "Arrived" was pressed by mistake. */
  async undoArrival(
    manager: EntityManager,
    mainClinicId: string,
    appointmentId: string,
  ): Promise<void> {
    if (
      !(await this.visits.voidWaiting(manager, mainClinicId, appointmentId))
    ) {
      throw new AppException(HttpStatus.CONFLICT, 'VISIT_CLOSED');
    }
  }

  /** Left before the doctor saw them. */
  async leave(user: AuthUser, id: string): Promise<void> {
    const scope = await this.details.scopeOf(user);
    const found = await this.visits.findInQueue(scope, id);
    if (!found) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    await this.dataSource.transaction(async (manager) => {
      const patient = await this.patients.lock(
        manager,
        scope.mainClinicId,
        found.patientId,
      );
      const visit = await this.visits.findInQueue(scope, id, manager);
      if (visit?.status !== 'waiting' || visit.patientId !== patient.id) {
        throw new AppException(HttpStatus.CONFLICT, 'VISIT_CLOSED');
      }
      await this.visits.updateWith(manager, visit, {
        status: 'left',
        endedAt: new Date(),
      });
      await this.patients.release(manager, patient, visit.doctorId);
      await this.patients.log(manager, user, patient, {
        action: 'patientLeft',
        targetId: id,
      });
    });
  }
}
