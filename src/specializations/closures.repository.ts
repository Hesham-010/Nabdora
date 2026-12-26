import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import { ClinicClosure } from './specialization.entities.js';

@Injectable()
export class ClosuresRepository extends BaseRepository<ClinicClosure> {
  constructor(
    @InjectRepository(ClinicClosure) repository: Repository<ClinicClosure>,
  ) {
    super(repository);
  }
}
