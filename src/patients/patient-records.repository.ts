import {
  type DeepPartial,
  type EntityManager,
  type FindOptionsOrder,
  type FindOptionsWhere,
  type QueryDeepPartialEntity,
  type SelectQueryBuilder,
} from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import type { Patient } from './patient.entities.js';

type Owned = { id: string; clinicId: string; patientId: string };

/**
 * A table of what a patient's file holds. Its methods take the patient, whom
 * `PatientAccessService` returned: that is the check that the reader may see them.
 */
export abstract class PatientRecordsRepository<
  T extends Owned,
> extends BaseRepository<T> {
  findOf(
    patient: Patient,
    order: FindOptionsOrder<T>,
    manager: EntityManager = this.repository.manager,
  ): Promise<T[]> {
    return manager.find(this.repository.target, {
      where: this.of(patient),
      order,
    });
  }

  findOneOf(
    patient: Patient,
    id: string,
    manager: EntityManager = this.repository.manager,
  ): Promise<T | null> {
    return manager.findOneBy(this.repository.target, this.of(patient, id));
  }

  listOf(
    patient: Patient,
    query: ListQueryDto,
    config: ListConfig,
  ): SelectQueryBuilder<T> {
    return buildListQuery(
      this.repository,
      [patient.mainClinicId],
      query,
      config,
    ).andWhere(`${config.alias}.patientId = :patientId`, {
      patientId: patient.id,
    });
  }

  async insertFor(
    manager: EntityManager,
    patient: Patient,
    data: DeepPartial<T>,
  ): Promise<T> {
    const row = manager.create(this.repository.target, {
      ...data,
      clinicId: patient.mainClinicId,
      patientId: patient.id,
    } as DeepPartial<T>);
    await manager.insert(
      this.repository.target,
      row as QueryDeepPartialEntity<T>,
    );
    return row;
  }

  async updateOf(
    manager: EntityManager,
    patient: Patient,
    id: string,
    changes: QueryDeepPartialEntity<T>,
  ): Promise<void> {
    await manager.update(this.repository.target, this.of(patient, id), changes);
  }

  async moveAll(
    manager: EntityManager,
    from: Patient,
    to: Patient,
  ): Promise<void> {
    await manager.query(
      `UPDATE ${this.repository.metadata.tableName} SET patient_id = $3
       WHERE patient_id = $1 AND clinic_id = $2`,
      [from.id, from.mainClinicId, to.id],
    );
  }

  protected of(patient: Patient, id?: string): FindOptionsWhere<T> {
    return {
      patientId: patient.id,
      clinicId: patient.mainClinicId,
      ...(id && { id }),
    } as unknown as FindOptionsWhere<T>;
  }
}
