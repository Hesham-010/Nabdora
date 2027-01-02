import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import { ClinicService } from './clinic-service.entity.js';

@Injectable()
export class ServicesRepository extends BaseRepository<ClinicService> {
  constructor(
    @InjectRepository(ClinicService) repository: Repository<ClinicService>,
  ) {
    super(repository);
  }

  /** For the website: only what a patient may see, in these specializations. */
  listVisible(
    clinicId: string,
    clinicSpecializationIds: string[],
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[ClinicService[], number]> {
    return buildListQuery(this.repository, [clinicId], query, config)
      .andWhere('service.isVisible')
      .andWhere('service.disabledAt IS NULL')
      .andWhere('service.clinicSpecializationId = ANY(:visibleIds)', {
        visibleIds: clinicSpecializationIds,
      })
      .getManyAndCount();
  }

  /** The disabled ones too. */
  findAll(
    clinicId: string,
    ids: string[],
    manager: EntityManager = this.repository.manager,
  ): Promise<ClinicService[]> {
    return manager.findBy(ClinicService, { id: In(ids), clinicId });
  }

  /** Returns the image before it, or undefined when there is no such service. */
  async replaceImage(
    manager: EntityManager,
    clinicIds: string[],
    id: string,
    imageFileId: string | null,
  ): Promise<string | null | undefined> {
    const service = await manager.findOne(ClinicService, {
      where: { id, clinicId: In(clinicIds) },
      lock: { mode: 'for_no_key_update' },
    });
    if (!service) return undefined;
    await manager.update(ClinicService, { id }, { imageFileId });
    return service.imageFileId;
  }

  /** `delete()` in a transaction. Returns the image it had, or undefined when there is no such service. */
  async deleteWith(
    manager: EntityManager,
    clinicIds: string[],
    id: string,
  ): Promise<string | null | undefined> {
    const service = await manager.findOne(ClinicService, {
      where: { id, clinicId: In(clinicIds) },
      lock: { mode: 'pessimistic_write' },
    });
    if (!service) return undefined;
    await manager.delete(ClinicService, { id });
    return service.imageFileId;
  }
}
