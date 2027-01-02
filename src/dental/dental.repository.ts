import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { Patient } from '../patients/patient.entities.js';
import type { Visit } from '../visits/visit.entities.js';
import type { EffectKind } from './chart.js';
import { DentalRecord, ServiceEffect } from './dental.entities.js';

@Injectable()
export class DentalRepository extends BaseRepository<DentalRecord> {
  constructor(
    @InjectRepository(DentalRecord) repository: Repository<DentalRecord>,
  ) {
    super(repository);
  }

  /** Everything ever recorded, in the order it was. The caller checks who may see the patient. */
  findOf(
    { id, mainClinicId }: Pick<Patient, 'id' | 'mainClinicId'>,
    manager: EntityManager = this.repository.manager,
  ): Promise<DentalRecord[]> {
    return manager
      .createQueryBuilder(DentalRecord, 'record')
      .innerJoin('visits', 'visit', 'visit.id = record.visitId')
      .where('record.patientId = :id', { id })
      .andWhere('record.clinicId = :mainClinicId', { mainClinicId })
      .orderBy('visit.started_at')
      .addOrderBy('visit.id')
      .addOrderBy('record.position')
      .getMany();
  }

  /** The teeth that another visit, still open, has touched: it may yet change its mind. */
  async busyTeeth(
    manager: EntityManager,
    { id, mainClinicId, patientId }: Visit,
  ): Promise<Set<number>> {
    const rows = await manager
      .createQueryBuilder(DentalRecord, 'record')
      .innerJoin(
        'visits',
        'visit',
        `visit.id IN (record.visitId, record.closedVisitId) AND visit.status = 'inProgress' AND visit.id <> :id`,
        { id },
      )
      .where('record.patientId = :patientId', { patientId })
      .andWhere('record.clinicId = :mainClinicId', { mainClinicId })
      .getMany();
    return new Set(rows.flatMap(({ teeth }) => teeth));
  }

  /** The chart as it was before this visit. */
  async undo(
    manager: EntityManager,
    { id, mainClinicId: clinicId }: Visit,
  ): Promise<void> {
    await manager.delete(DentalRecord, { visitId: id, clinicId });
    await manager.update(
      DentalRecord,
      { closedVisitId: id, clinicId },
      { closedVisitId: null, closeReason: null, closeNote: null },
    );
  }

  async add(manager: EntityManager, rows: DentalRecord[]): Promise<void> {
    if (rows.length > 0) await manager.insert(DentalRecord, rows);
  }

  async close(
    manager: EntityManager,
    { id, clinicId, closedVisitId, closeReason, closeNote }: DentalRecord,
  ): Promise<void> {
    await manager.update(
      DentalRecord,
      { id, clinicId },
      { closedVisitId, closeReason, closeNote },
    );
  }

  effectsOf(
    clinicId: string,
    serviceIds?: string[],
    manager: EntityManager = this.repository.manager,
  ): Promise<ServiceEffect[]> {
    return manager.findBy(ServiceEffect, {
      clinicId,
      ...(serviceIds && { serviceId: In(serviceIds) }),
    });
  }

  async setEffect(
    clinicId: string,
    serviceId: string,
    effect: EffectKind | null,
  ): Promise<void> {
    const { manager } = this.repository;
    if (effect) {
      await manager.upsert(ServiceEffect, { clinicId, serviceId, effect }, [
        'serviceId',
      ]);
    } else {
      await manager.delete(ServiceEffect, { clinicId, serviceId });
    }
  }

  /** For a merge of two files. What then cannot both be true is shown to the doctor. */
  async moveAll(
    manager: EntityManager,
    from: Patient,
    to: Patient,
  ): Promise<void> {
    await manager.update(
      DentalRecord,
      { patientId: from.id, clinicId: from.mainClinicId },
      { patientId: to.id },
    );
  }
}
