import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import { ClinicSpecialization } from './specialization.entities.js';

/** The rows it reads come with their `specialization`. */
@Injectable()
export class ClinicSpecializationsRepository extends BaseRepository<ClinicSpecialization> {
  constructor(
    @InjectRepository(ClinicSpecialization)
    repository: Repository<ClinicSpecialization>,
  ) {
    super(repository);
  }

  override list(
    clinicIds: string[],
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[ClinicSpecialization[], number]> {
    return buildListQuery(this.repository, clinicIds, query, config)
      .innerJoinAndSelect('own.specialization', 'specialization')
      .getManyAndCount();
  }

  /** `list()` for the website: what the clinic hides is left out. */
  listVisible(
    clinicId: string,
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[ClinicSpecialization[], number]> {
    return buildListQuery(this.repository, [clinicId], query, config)
      .innerJoinAndSelect('own.specialization', 'specialization')
      .andWhere('own.isVisible')
      .getManyAndCount();
  }

  override findById(
    clinicIds: string[],
    id: string,
  ): Promise<ClinicSpecialization | null> {
    return this.repository.findOne({
      where: { id, clinicId: In(clinicIds) },
      relations: { specialization: true },
    });
  }

  findVisibleBySlug(
    clinicId: string,
    slug: string,
  ): Promise<ClinicSpecialization | null> {
    return this.repository.findOne({
      where: { clinicId, isVisible: true, specialization: { slug } },
      relations: { specialization: true },
    });
  }

  /** Of a main clinic, the hidden ones too. */
  findAll(clinicIds: string[], ids: string[]): Promise<ClinicSpecialization[]> {
    return this.repository.find({
      where: { id: In(ids), clinicId: In(clinicIds) },
      relations: { specialization: true },
    });
  }

  async findVisibleIds(clinicId: string): Promise<string[]> {
    const rows = await this.repository.find({
      select: { id: true },
      where: { clinicId, isVisible: true },
    });
    return rows.map(({ id }) => id);
  }
}
