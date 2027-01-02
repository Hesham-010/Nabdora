import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  In,
  type QueryDeepPartialEntity,
  Repository,
  type SelectQueryBuilder,
} from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import { onConstraint } from '../errors/on-constraint.js';
import type { Patient } from '../patients/patient.entities.js';
import { Appointment } from './appointment.entities.js';
import type { ScheduleScope } from '../visits/schedule-scope.js';

/** Every appointment of the places the user sees, and their own as a doctor in any place. */
const VISIBLE =
  '(appointment.clinicId = ANY(:places) OR appointment.doctorId = :userId)';

const COMING = `appointment.status = 'booked' AND appointment.startsAt > now()`;

/** Two bookings of one time that arrive together: the database lets one in. */
export const onOverlap = onConstraint({
  appointments_doctor_no_overlap: 'SLOT_TAKEN',
  appointments_patient_no_overlap: 'PATIENT_BUSY',
});

@Injectable()
export class AppointmentsRepository extends BaseRepository<Appointment> {
  constructor(
    @InjectRepository(Appointment) repository: Repository<Appointment>,
  ) {
    super(repository);
  }

  listVisible(
    scope: ScheduleScope,
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[Appointment[], number]> {
    return buildListQuery(this.repository, idsOf(scope), query, config)
      .andWhere(VISIBLE, scope)
      .getManyAndCount();
  }

  /** With a manager, it also locks the row until the transaction ends. */
  findVisible(
    scope: ScheduleScope,
    id: string,
    manager?: EntityManager,
  ): Promise<Appointment | null> {
    return this.one(id, manager)
      .andWhere('appointment.mainClinicId = :mainClinicId', scope)
      .andWhere(VISIBLE, scope)
      .getOne();
  }

  /** The coming ones a user sees, in order. */
  findComing(
    scope: ScheduleScope,
    { clinicId, doctorId }: { clinicId?: string; doctorId?: string },
  ): Promise<Appointment[]> {
    const query = this.repository
      .createQueryBuilder('appointment')
      .where('appointment.mainClinicId = :mainClinicId', scope)
      .andWhere(VISIBLE, scope)
      .andWhere(COMING)
      .orderBy('appointment.startsAt')
      .addOrderBy('appointment.id');
    if (clinicId) {
      query.andWhere('appointment.clinicId = :clinicId', { clinicId });
    }
    if (doctorId) {
      query.andWhere('appointment.doctorId = :doctorId', { doctorId });
    }
    return query.getMany();
  }

  /** Every coming one of these patients. The caller checks who may see them. */
  comingOf(mainClinicId: string, patientIds: string[]): Promise<Appointment[]> {
    return this.repository
      .createQueryBuilder('appointment')
      .where('appointment.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('appointment.patientId = ANY(:patientIds)', { patientIds })
      .andWhere(COMING)
      .getMany();
  }

  /** When these doctors are taken between two moments, in any place. */
  findBusy(
    mainClinicId: string,
    doctorIds: string[],
    from: Date,
    to: Date,
  ): Promise<Appointment[]> {
    return this.repository
      .createQueryBuilder('appointment')
      .where('appointment.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('appointment.doctorId = ANY(:doctorIds)', { doctorIds })
      .andWhere(`appointment.status IN ('booked', 'arrived')`)
      .andWhere('appointment.startsAt < :to', { to })
      .andWhere('appointment.endsAt > :from', { from })
      .getMany();
  }

  /** How often this patient did not come, and how often the patient cancelled. */
  async countMissed(
    mainClinicId: string,
    patientId: string,
  ): Promise<{ noShows: number; cancellations: number }> {
    const row = await this.repository
      .createQueryBuilder('appointment')
      .select(`count(*) FILTER (WHERE appointment.status = 'noShow')::int`, 'n')
      .addSelect(
        'count(*) FILTER (WHERE appointment.isPatientCancel)::int',
        'c',
      )
      .where('appointment.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('appointment.patientId = :patientId', { patientId })
      .getRawOne<{ n: number; c: number }>();
    return { noShows: row!.n, cancellations: row!.c };
  }

  /** The next visit that the doctor chose in each of these visits. */
  findFollowUpsOf(
    mainClinicId: string,
    visitIds: string[],
  ): Promise<Appointment[]> {
    return this.repository
      .createQueryBuilder('appointment')
      .where('appointment.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('appointment.followUpOfVisitId = ANY(:visitIds)', { visitIds })
      .andWhere(COMING)
      .orderBy('appointment.startsAt')
      .getMany();
  }

  // For the website: `patientIds` are the files linked to the account.

  listOf(
    clinicIds: string[],
    patientIds: string[],
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[Appointment[], number]> {
    return buildListQuery(this.repository, clinicIds, query, config)
      .andWhere('appointment.patientId = ANY(:patientIds)', { patientIds })
      .getManyAndCount();
  }

  /** With a manager, it also locks the row until the transaction ends. */
  findOneOf(
    patientIds: string[],
    id: string,
    manager?: EntityManager,
  ): Promise<Appointment | null> {
    return this.one(id, manager)
      .andWhere('appointment.patientId = ANY(:patientIds)', { patientIds })
      .getOne();
  }

  countComing(
    manager: EntityManager,
    mainClinicId: string,
    accountId: string,
  ): Promise<number> {
    return manager
      .createQueryBuilder(Appointment, 'appointment')
      .where('appointment.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('appointment.bookedByAccountId = :accountId', { accountId })
      .andWhere(COMING)
      .getCount();
  }

  /** Whether the patient has a coming exam with this doctor, booked on the website, besides `exceptId`. */
  hasComing(
    manager: EntityManager,
    patientId: string,
    doctorId: string,
    exceptId: string | null = null,
  ): Promise<boolean> {
    return manager
      .createQueryBuilder(Appointment, 'appointment')
      .where('appointment.patientId = :patientId', { patientId })
      .andWhere('appointment.doctorId = :doctorId', { doctorId })
      .andWhere('appointment.id IS DISTINCT FROM :exceptId', { exceptId })
      .andWhere(`appointment.type = 'exam'`)
      .andWhere('appointment.bookedByAccountId IS NOT NULL')
      .andWhere(COMING)
      .getExists();
  }

  /**
   * Those who book with one doctor, or from one account, wait for each other
   * until the transaction ends. Without it, two overlapping bookings could
   * wait for each other in the database for ever.
   * Always after the lock on the patient.
   */
  async lockFor(manager: EntityManager, id: string): Promise<void> {
    await manager.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [id],
    );
  }

  async insertWith(
    manager: EntityManager,
    data: Partial<Appointment>,
  ): Promise<Appointment> {
    const appointment = manager.create(Appointment, data);
    await manager.insert(Appointment, appointment).catch(onOverlap);
    return appointment;
  }

  async updateWith(
    manager: EntityManager,
    { id, mainClinicId }: Appointment,
    changes: QueryDeepPartialEntity<Appointment>,
  ): Promise<void> {
    await manager
      .update(Appointment, { id, mainClinicId }, changes)
      .catch(onOverlap);
  }

  /** For a merge of two files. Refused when the two have appointments at one time. */
  async moveAll(
    manager: EntityManager,
    from: Patient,
    to: Patient,
  ): Promise<void> {
    await manager
      .update(
        Appointment,
        { patientId: from.id, mainClinicId: from.mainClinicId },
        { patientId: to.id, patientClinicId: to.clinicId },
      )
      .catch(onOverlap);
  }

  /**
   * The appointments that need a reminder now, in every clinic. Marks them in
   * the same statement, so that two servers never take the same one.
   */
  async claimDue(before: Date, limit: number): Promise<Appointment[]> {
    const [rows] = await this.repository.query<[{ id: string }[], number]>(
      `UPDATE appointments SET reminded_at = now()
       WHERE id IN (
         SELECT id FROM appointments
         WHERE status = 'booked' AND reminded_at IS NULL
           AND starts_at > now() AND starts_at <= $1
         ORDER BY starts_at LIMIT $2
         FOR UPDATE SKIP LOCKED
       )
       RETURNING id`,
      [before, limit],
    );
    return this.repository.findBy({ id: In(rows.map(({ id }) => id)) });
  }

  private one(
    id: string,
    manager?: EntityManager,
  ): SelectQueryBuilder<Appointment> {
    const query = (manager ?? this.repository.manager)
      .createQueryBuilder(Appointment, 'appointment')
      .where('appointment.id = :id', { id });
    return manager ? query.setLock('for_no_key_update') : query;
  }
}

const idsOf = ({ family }: ScheduleScope) => family.map(({ id }) => id);
