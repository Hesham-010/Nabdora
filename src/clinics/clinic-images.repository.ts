import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, In, Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import { Clinic, ClinicImage } from './clinic.entity.js';

const order = { position: 'ASC', id: 'ASC' } as const;

@Injectable()
export class ClinicImagesRepository extends BaseRepository<ClinicImage> {
  constructor(
    @InjectRepository(ClinicImage) repository: Repository<ClinicImage>,
  ) {
    super(repository);
  }

  /** In their order, the cover first. */
  findOf(clinicIds: string[]): Promise<ClinicImage[]> {
    return this.repository.find({
      where: { clinicId: In(clinicIds) },
      order,
    });
  }

  /** Two changes to the photos of one place wait for each other. */
  async lockOf(
    manager: EntityManager,
    clinicId: string,
  ): Promise<ClinicImage[]> {
    await manager.findOne(Clinic, {
      select: { id: true },
      where: { id: clinicId },
      lock: { mode: 'for_no_key_update' },
    });
    return manager.find(ClinicImage, { where: { clinicId }, order });
  }

  async insertWith(
    manager: EntityManager,
    data: Pick<ClinicImage, 'clinicId' | 'fileId' | 'position'>,
  ): Promise<ClinicImage> {
    const image = manager.create(ClinicImage, data);
    await manager.insert(ClinicImage, image);
    return image;
  }

  async setPosition(
    manager: EntityManager,
    id: string,
    position: number,
  ): Promise<void> {
    await manager.update(ClinicImage, { id }, { position });
  }

  async deleteWith(manager: EntityManager, id: string): Promise<void> {
    await manager.delete(ClinicImage, { id });
  }
}
