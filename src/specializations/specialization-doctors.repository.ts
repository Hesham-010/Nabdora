import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import { SpecializationDoctor } from './specialization.entities.js';

@Injectable()
export class SpecializationDoctorsRepository extends BaseRepository<SpecializationDoctor> {
  constructor(
    @InjectRepository(SpecializationDoctor)
    repository: Repository<SpecializationDoctor>,
  ) {
    super(repository);
  }

  async userIdsOf(
    clinicIds: string[],
    clinicSpecializationId: string,
  ): Promise<string[]> {
    const rows = await this.repository.findBy({
      clinicSpecializationId,
      clinicId: In(clinicIds),
    });
    return rows.map(({ userId }) => userId);
  }

  existsFor(clinicIds: string[], userId: string): Promise<boolean> {
    return this.repository.existsBy({ userId, clinicId: In(clinicIds) });
  }

  findDoctor(
    clinicIds: string[],
    clinicSpecializationId: string,
    userId: string,
  ): Promise<SpecializationDoctor | null> {
    return this.repository.findOneBy({
      clinicSpecializationId,
      userId,
      clinicId: In(clinicIds),
    });
  }
}
