import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { Lang } from '../i18n/messages.js';
import { PatientAccount } from './patient-account.entity.js';

/** Accounts belong to no clinic, so this does not extend `BaseRepository`. */
@Injectable()
export class PatientAccountsRepository {
  constructor(
    @InjectRepository(PatientAccount)
    private readonly repository: Repository<PatientAccount>,
  ) {}

  findById(id: string): Promise<PatientAccount | null> {
    return this.repository.findOneBy({ id });
  }

  findByIds(ids: string[]): Promise<PatientAccount[]> {
    return this.repository.findBy({ id: In(ids) });
  }

  findByEmail(email: string): Promise<PatientAccount | null> {
    return this.repository.findOneBy({ email });
  }

  async insert(
    data: Pick<PatientAccount, 'name' | 'email' | 'passwordHash' | 'lang'>,
  ): Promise<PatientAccount> {
    const account = this.repository.create(data);
    await this.repository.insert(account);
    return account;
  }

  async setPassword(id: string, passwordHash: string): Promise<void> {
    await this.repository.update({ id }, { passwordHash });
  }

  async setLang(id: string, lang: Lang): Promise<void> {
    await this.repository.update({ id }, { lang });
  }

  /** Only while `email` is still the account's address. */
  async markVerified(id: string, email: string): Promise<boolean> {
    const { affected } = await this.repository.update(
      { id, email },
      { emailVerifiedAt: new Date() },
    );
    return affected === 1;
  }
}
