import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, IsNull, Repository } from 'typeorm';
import type { ListQueryDto } from '../database/list-query.dto.js';
import {
  buildSystemListQuery,
  type ListConfig,
} from '../database/list-query.js';
import { Clinic } from './clinic.entity.js';

/** `clinics` is the tenant itself and has no clinic_id, so this does not extend `BaseRepository`. */
@Injectable()
export class ClinicsRepository {
  constructor(
    @InjectRepository(Clinic) private readonly repository: Repository<Clinic>,
  ) {}

  findById(id: string): Promise<Clinic | null> {
    return this.repository.findOneBy({ id });
  }

  /** The clinic, its main clinic and its branches. */
  findFamily(id: string): Promise<Clinic[]> {
    return this.repository
      .createQueryBuilder('clinic')
      .where('clinic.id = :id', { id })
      .orWhere('clinic.parentId = :id')
      .orWhere(
        'clinic.id = (SELECT own.parent_id FROM clinics own WHERE own.id = :id)',
      )
      .getMany();
  }

  findOpen(ids: string[]): Promise<Clinic[]> {
    return this.repository.findBy({ id: In(ids), disabledAt: IsNull() });
  }

  async findAllIds(): Promise<string[]> {
    const rows = await this.repository.find({ select: { id: true } });
    return rows.map(({ id }) => id);
  }

  /** Every main clinic. For the super admin only. */
  listMain(
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[Clinic[], number]> {
    return buildSystemListQuery(this.repository, query, config)
      .andWhere('clinic.parentId IS NULL')
      .getManyAndCount();
  }

  async insertMain(
    manager: EntityManager,
    names: { nameAr: string; nameEn?: string },
  ): Promise<Clinic> {
    const clinic = manager.create(Clinic, names);
    await manager.insert(Clinic, clinic);
    return clinic;
  }

  /** Returns the logo before it, or undefined when there is no such main clinic. */
  async replaceLogo(
    manager: EntityManager,
    id: string,
    logoFileId: string | null,
  ): Promise<string | null | undefined> {
    const clinic = await manager.findOne(Clinic, {
      where: { id, parentId: IsNull() },
      // Not pessimistic_write: with the new file's foreign key, two uploads would deadlock.
      lock: { mode: 'for_no_key_update' },
    });
    if (!clinic) return undefined;
    await manager.update(Clinic, { id }, { logoFileId });
    return clinic.logoFileId;
  }

  async setDisabledAt(id: string, disabledAt: Date | null): Promise<boolean> {
    const { affected } = await this.repository.update(
      { id, parentId: IsNull() },
      { disabledAt },
    );
    return affected === 1;
  }
}
