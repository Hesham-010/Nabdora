import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import { type BookingRules, BookingSettings } from './appointment.entities.js';

@Injectable()
export class BookingSettingsRepository extends BaseRepository<BookingSettings> {
  constructor(
    @InjectRepository(BookingSettings) repository: Repository<BookingSettings>,
  ) {
    super(repository);
  }

  findOf(mainClinicId: string): Promise<BookingSettings | null> {
    return this.repository.findOneBy({ clinicId: mainClinicId });
  }

  /** The first change of a clinic makes its row. */
  async save(mainClinicId: string, rules: BookingRules): Promise<void> {
    await this.repository.upsert({ ...rules, clinicId: mainClinicId }, [
      'clinicId',
    ]);
  }
}
