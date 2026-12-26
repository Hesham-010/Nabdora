import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type DeepPartial,
  type EntityManager,
  type QueryDeepPartialEntity,
  Repository,
} from 'typeorm';
import type { ListQueryDto } from '../database/list-query.dto.js';
import {
  buildSystemListQuery,
  type ListConfig,
} from '../database/list-query.js';
import {
  ClinicSpecialization,
  Specialization,
} from './specialization.entities.js';

/** Not a `BaseRepository`: the list is for the whole system and has no clinic. */
@Injectable()
export class SpecializationsRepository {
  constructor(
    @InjectRepository(Specialization)
    private readonly repository: Repository<Specialization>,
  ) {}

  list(
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[Specialization[], number]> {
    return buildSystemListQuery(
      this.repository,
      query,
      config,
    ).getManyAndCount();
  }

  /** What the clinic may still add. */
  listAvailable(
    clinicId: string,
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[Specialization[], number]> {
    return buildSystemListQuery(this.repository, query, config)
      .andWhere('specialization.disabledAt IS NULL')
      .andWhere(
        `NOT EXISTS (SELECT FROM clinic_specializations own
          WHERE own.specialization_id = specialization.id AND own.clinic_id = :clinicId)`,
        { clinicId },
      )
      .getManyAndCount();
  }

  findById(id: string): Promise<Specialization | null> {
    return this.repository.findOneBy({ id });
  }

  /** How many clinics have each one, over every clinic: for the super admin only. */
  async countClinics(ids: string[]): Promise<Map<string, number>> {
    const rows = await this.repository.manager
      .createQueryBuilder(ClinicSpecialization, 'own')
      .select('own.specialization_id', 'id')
      .addSelect('count(*)::int', 'count')
      .where('own.specialization_id = ANY(:ids)', { ids })
      .groupBy('own.specialization_id')
      .getRawMany<{ id: string; count: number }>();
    return new Map(rows.map(({ id, count }) => [id, count]));
  }

  async insert(data: DeepPartial<Specialization>): Promise<string> {
    const row = this.repository.create(data);
    await this.repository.insert(row as QueryDeepPartialEntity<Specialization>);
    return row.id;
  }

  /** The row must exist. Does nothing for an empty PATCH body, on which TypeORM throws. */
  async update(
    id: string,
    changes: QueryDeepPartialEntity<Specialization>,
  ): Promise<void> {
    if (Object.values(changes).every((value) => value === undefined)) return;
    await this.repository.update({ id }, changes);
  }

  /** Returns the file before it, or undefined when there is no such specialization. */
  async replaceFile(
    manager: EntityManager,
    id: string,
    column: 'iconFileId' | 'imageFileId',
    fileId: string | null,
  ): Promise<string | null | undefined> {
    const row = await manager.findOne(Specialization, {
      where: { id },
      lock: { mode: 'for_no_key_update' },
    });
    if (!row) return undefined;
    await manager.update(Specialization, { id }, { [column]: fileId });
    return row[column];
  }

  /** Returns the ids of its images, or null when there is no such specialization. */
  async delete(
    manager: EntityManager,
    id: string,
  ): Promise<(string | null)[] | null> {
    const row = await manager.findOne(Specialization, {
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!row) return null;
    await manager.delete(Specialization, { id });
    return [row.iconFileId, row.imageFileId];
  }
}
