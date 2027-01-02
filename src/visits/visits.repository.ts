import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  type EntityTarget,
  In,
  type QueryDeepPartialEntity,
  Repository,
} from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import { onConstraint } from '../errors/on-constraint.js';
import type { Patient } from '../patients/patient.entities.js';
import { addDays, type Day, today } from '../time/cairo-time.js';
import type { ScheduleScope } from './schedule-scope.js';
import {
  Visit,
  VisitAddendum,
  VisitMedication,
  VisitService,
} from './visit.entities.js';

/** Every visit of the places the user sees, and their own as a doctor in any place. */
const VISIBLE = '(visit.clinicId = ANY(:places) OR visit.doctorId = :userId)';

const onOpenVisit = onConstraint({
  visits_open_once: 'PATIENT_ALREADY_WAITING',
});

/** What the doctor adds besides the text of the visit. */
export interface VisitParts {
  medications: VisitMedication[];
  services: VisitService[];
  addenda: VisitAddendum[];
}

@Injectable()
export class VisitsRepository extends BaseRepository<Visit> {
  constructor(@InjectRepository(Visit) repository: Repository<Visit>) {
    super(repository);
  }

  /** Whoever is here today, by the time of their appointment, and then those without one as they came. */
  listQueue(
    scope: ScheduleScope,
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[Visit[], number]> {
    return (
      buildListQuery(
        this.repository,
        scope.family.map(({ id }) => id),
        query,
        config,
      )
        .andWhere(VISIBLE, scope)
        .andWhere(`visit.status <> 'voided'`)
        // A shift that passes midnight still has the patients of yesterday.
        .andWhere(
          `(visit.day = :today OR (visit.day = :yesterday AND visit.status IN ('waiting', 'inProgress')))`,
          { today: today(), yesterday: addDays(today(), -1) },
        )
        .orderBy('visit.bookedAt', 'ASC', 'NULLS LAST')
        .addOrderBy('visit.arrivedAt')
        .addOrderBy('visit.id')
        .getManyAndCount()
    );
  }

  /** In the queue of the user. With a manager, it also locks the row until the transaction ends. */
  findInQueue(
    scope: ScheduleScope,
    id: string,
    manager?: EntityManager,
  ): Promise<Visit | null> {
    return this.one(scope.mainClinicId, id, manager)
      .andWhere(VISIBLE, scope)
      .getOne();
  }

  /** For whoever the caller lets see the patient. */
  listOf(
    patient: Patient,
    familyIds: string[],
    query: ListQueryDto,
    config: ListConfig,
    { forPatient = false } = {},
  ): Promise<[Visit[], number]> {
    const list = buildListQuery(this.repository, familyIds, query, config)
      .andWhere('visit.patientId = :of', { of: patient.id })
      .andWhere(`visit.status <> 'voided'`);
    if (forPatient) list.andWhere(`visit.status = 'done'`);
    return list.getManyAndCount();
  }

  /** The caller checks who may see it. With a manager, it also locks the row until the transaction ends. */
  findIn(
    mainClinicId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<Visit | null> {
    return this.one(mainClinicId, id, manager).getOne();
  }

  /** The caller checks who may see them. */
  findAll(mainClinicId: string, ids: string[]): Promise<Visit[]> {
    return this.repository.findBy({ id: In(ids), mainClinicId });
  }

  /** Whether a doctor has ever started a visit of this patient. */
  hasStarted(patient: Patient, manager: EntityManager): Promise<boolean> {
    return manager.existsBy(Visit, {
      patientId: patient.id,
      mainClinicId: patient.mainClinicId,
      status: In(['inProgress', 'done']),
    });
  }

  async insertWith(
    manager: EntityManager,
    data: Partial<Visit>,
  ): Promise<Visit> {
    const visit = manager.create(Visit, data);
    await manager.insert(Visit, visit).catch(onOpenVisit);
    return visit;
  }

  async updateWith(
    manager: EntityManager,
    { id, mainClinicId }: Visit,
    changes: QueryDeepPartialEntity<Visit>,
  ): Promise<void> {
    await manager.update(Visit, { id, mainClinicId }, changes);
  }

  /** The appointment goes back to booked. Returns false when the doctor has started. */
  async voidWaiting(
    manager: EntityManager,
    mainClinicId: string,
    appointmentId: string,
  ): Promise<boolean> {
    const { affected } = await manager.update(
      Visit,
      { appointmentId, mainClinicId, status: 'waiting' },
      { status: 'voided', endedAt: new Date() },
    );
    return Boolean(affected);
  }

  /** For a merge of two files. Refused when one doctor has both open. */
  async moveAll(
    manager: EntityManager,
    from: Patient,
    to: Patient,
  ): Promise<void> {
    await manager
      .update(
        Visit,
        { patientId: from.id, mainClinicId: from.mainClinicId },
        { patientId: to.id },
      )
      .catch(onOpenVisit);
  }

  async partsOf(
    { id: visitId, mainClinicId: clinicId }: Visit,
    manager: EntityManager = this.repository.manager,
  ): Promise<VisitParts> {
    const where = { visitId, clinicId };
    return {
      medications: await manager.find(VisitMedication, {
        where,
        order: { position: 'ASC' },
      }),
      services: await manager.find(VisitService, {
        where,
        order: { position: 'ASC' },
      }),
      addenda: await manager.find(VisitAddendum, {
        where,
        order: { createdAt: 'ASC' },
      }),
    };
  }

  /** The prescriptions of several visits, for the website. */
  medicationsOf(visits: Visit[]): Promise<VisitMedication[]> {
    return this.repository.manager.find(VisitMedication, {
      where: {
        visitId: In(visits.map(({ id }) => id)),
        clinicId: In(visits.map(({ mainClinicId }) => mainClinicId)),
      },
      order: { position: 'ASC' },
    });
  }

  /** Of several visits, for their invoices. */
  servicesOf(
    visits: Visit[],
    manager: EntityManager = this.repository.manager,
  ): Promise<VisitService[]> {
    return manager.find(VisitService, {
      where: {
        visitId: In(visits.map(({ id }) => id)),
        clinicId: In(visits.map(({ mainClinicId }) => mainClinicId)),
      },
      order: { position: 'ASC' },
    });
  }

  /** The closed visits of these places, by day. */
  listDone(
    mainClinicId: string,
    places: string[],
    from: Day,
    before: Day,
  ): Promise<Visit[]> {
    return this.repository
      .createQueryBuilder('visit')
      .where('visit.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('visit.clinicId = ANY(:places)', { places })
      .andWhere(`visit.status = 'done'`)
      .andWhere('visit.day >= :from AND visit.day < :before', { from, before })
      .orderBy('visit.day')
      .addOrderBy('visit.arrivedAt')
      .addOrderBy('visit.id')
      .getMany();
  }

  /** Of these visits, those the patient left, or that were undone and the patient did not arrive again. */
  async missedAmong(mainClinicId: string, ids: string[]): Promise<Set<string>> {
    const rows = await this.repository
      .createQueryBuilder('visit')
      .where('visit.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('visit.id = ANY(:ids)', { ids })
      .andWhere(`visit.status IN ('left', 'voided')`)
      .andWhere(
        `NOT EXISTS (SELECT 1 FROM visits again WHERE again.appointment_id = visit.appointmentId
          AND again.status IN ('waiting', 'inProgress', 'done'))`,
      )
      .getMany();
    return new Set(rows.map(({ id }) => id));
  }

  /** The new lines take the place of the old ones, in the order they come. */
  async replaceLines<T extends VisitMedication | VisitService>(
    manager: EntityManager,
    { id: visitId, mainClinicId: clinicId }: Visit,
    table: EntityTarget<T>,
    lines: Omit<T, 'id' | 'clinicId' | 'visitId' | 'position'>[],
  ): Promise<void> {
    await manager
      .createQueryBuilder()
      .delete()
      .from(table)
      .where({ visitId, clinicId })
      .execute();
    if (lines.length === 0) return;
    await manager.insert(
      table,
      lines.map((line, position) => ({
        ...line,
        visitId,
        clinicId,
        position,
      })) as unknown as QueryDeepPartialEntity<T>[],
    );
  }

  async addAddendum(
    manager: EntityManager,
    { id: visitId, mainClinicId: clinicId }: Visit,
    data: Pick<VisitAddendum, 'body' | 'createdBy'>,
  ): Promise<void> {
    await manager.insert(VisitAddendum, { ...data, visitId, clinicId });
  }

  private one(mainClinicId: string, id: string, manager?: EntityManager) {
    const query = (manager ?? this.repository.manager)
      .createQueryBuilder(Visit, 'visit')
      .where('visit.id = :id', { id })
      .andWhere('visit.mainClinicId = :mainClinicId', { mainClinicId });
    return manager ? query.setLock('for_no_key_update') : query;
  }
}
