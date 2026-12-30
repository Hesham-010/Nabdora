import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { ListQueryDto } from '../database/list-query.dto.js';
import {
  buildSystemListQuery,
  type ListConfig,
} from '../database/list-query.js';
import { ConsentText } from './patient.entities.js';

/** One text for the whole system, so this does not extend `BaseRepository`. */
@Injectable()
export class ConsentTextsRepository {
  constructor(
    @InjectRepository(ConsentText)
    private readonly repository: Repository<ConsentText>,
  ) {}

  list(
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[ConsentText[], number]> {
    return buildSystemListQuery(
      this.repository,
      query,
      config,
    ).getManyAndCount();
  }

  async findLatest(): Promise<ConsentText | null> {
    const [text] = await this.repository.find({
      order: { version: 'DESC' },
      take: 1,
    });
    return text ?? null;
  }

  findById(id: string): Promise<ConsentText | null> {
    return this.repository.findOneBy({ id });
  }

  findByIds(ids: string[]): Promise<ConsentText[]> {
    return this.repository.findBy({ id: In(ids) });
  }

  async insert(
    data: Pick<ConsentText, 'version' | 'bodyAr' | 'bodyEn' | 'createdBy'>,
  ): Promise<ConsentText> {
    const text = this.repository.create(data);
    await this.repository.insert(text);
    return text;
  }
}
