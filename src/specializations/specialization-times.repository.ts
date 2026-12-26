import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import { SpecializationTime } from './specialization.entities.js';

const OF_SPECIALIZATION = `time.specializationDoctorId IN (
  SELECT doctor.id FROM clinic_specialization_doctors doctor
  WHERE doctor.clinic_specialization_id = :clinicSpecializationId)`;

@Injectable()
export class SpecializationTimesRepository extends BaseRepository<SpecializationTime> {
  constructor(
    @InjectRepository(SpecializationTime)
    repository: Repository<SpecializationTime>,
  ) {
    super(repository);
  }

  listOf(
    clinicIds: string[],
    clinicSpecializationId: string,
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[SpecializationTime[], number]> {
    return buildListQuery(this.repository, clinicIds, query, config)
      .andWhere(OF_SPECIALIZATION, { clinicSpecializationId })
      .getManyAndCount();
  }

  /** The whole week, for the website's page of the specialization. */
  findWeek(
    clinicIds: string[],
    clinicSpecializationId: string,
  ): Promise<SpecializationTime[]> {
    return this.repository
      .createQueryBuilder('time')
      .where('time.clinicId = ANY(:clinicIds)', { clinicIds })
      .andWhere(OF_SPECIALIZATION, { clinicSpecializationId })
      .orderBy('time.weekday')
      .addOrderBy('time.startsAt')
      .getMany();
  }

  findOneOf(
    clinicIds: string[],
    clinicSpecializationId: string,
    id: string,
  ): Promise<SpecializationTime | null> {
    return this.repository
      .createQueryBuilder('time')
      .where('time.id = :id', { id })
      .andWhere('time.clinicId = ANY(:clinicIds)', { clinicIds })
      .andWhere(OF_SPECIALIZATION, { clinicSpecializationId })
      .getOne();
  }
}
