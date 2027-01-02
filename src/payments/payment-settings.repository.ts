import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import { type PaymentRules, PaymentSettings } from './payment.entities.js';

@Injectable()
export class PaymentSettingsRepository extends BaseRepository<PaymentSettings> {
  constructor(
    @InjectRepository(PaymentSettings) repository: Repository<PaymentSettings>,
  ) {
    super(repository);
  }

  findOf(mainClinicId: string): Promise<PaymentSettings | null> {
    return this.repository.findOneBy({ clinicId: mainClinicId });
  }

  /** The first change of a clinic makes its row. */
  async save(mainClinicId: string, rules: PaymentRules): Promise<void> {
    await this.repository.upsert({ ...rules, clinicId: mainClinicId }, [
      'clinicId',
    ]);
  }
}
