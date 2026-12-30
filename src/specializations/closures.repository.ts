import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThanOrEqual, Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import { ClinicClosure } from './specialization.entities.js';

@Injectable()
export class ClosuresRepository extends BaseRepository<ClinicClosure> {
  constructor(
    @InjectRepository(ClinicClosure) repository: Repository<ClinicClosure>,
  ) {
    super(repository);
  }

  /** The ones that have not ended before this day. */
  findFrom(clinicIds: string[], day: string): Promise<ClinicClosure[]> {
    return this.repository.findBy({
      clinicId: In(clinicIds),
      toDate: MoreThanOrEqual(day),
    });
  }
}
