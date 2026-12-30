import { HttpStatus, Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { AuthPatient } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import type { Lang } from '../../i18n/messages.js';
import type { PatientAccount } from '../patient-account.entity.js';
import { PatientAccountsRepository } from '../patient-accounts.repository.js';

@Injectable()
export class PatientAccountsService {
  constructor(
    private readonly accounts: PatientAccountsRepository,
    private readonly hasher: PasswordHasher,
  ) {}

  async loadAuthPatient(
    id: string,
    sessionId: string,
  ): Promise<AuthPatient | null> {
    const account = await this.accounts.findById(id);
    return (
      account && {
        kind: 'patient',
        id,
        sessionId,
        name: account.name,
        email: account.email,
        emailVerified: account.emailVerifiedAt !== null,
        lang: account.lang,
      }
    );
  }

  async register(
    name: string,
    email: string,
    password: string,
    lang: Lang,
  ): Promise<PatientAccount> {
    if (await this.accounts.findByEmail(email)) {
      throw new AppException(HttpStatus.CONFLICT, 'EMAIL_TAKEN');
    }
    const passwordHash = await this.hasher.hash(password);
    return this.accounts.insert({ name, email, passwordHash, lang });
  }

  /** The account's id, or null for a wrong email and a wrong password alike. */
  async verifyPassword(
    email: string,
    password: string,
  ): Promise<string | null> {
    const account = await this.accounts.findByEmail(email);
    // Always hashes, so the time taken does not tell which emails have accounts.
    const valid = await this.hasher.verify(password, account?.passwordHash);
    return account && valid ? account.id : null;
  }

  findByIds(ids: string[]): Promise<PatientAccount[]> {
    return this.accounts.findByIds(ids);
  }

  findByEmail(email: string): Promise<PatientAccount | null> {
    return this.accounts.findByEmail(email);
  }

  /** For the `lang` of a notification. */
  async langOf(id: string): Promise<Lang | undefined> {
    return (await this.accounts.findById(id))?.lang;
  }

  setLang(id: string, lang: Lang): Promise<void> {
    return this.accounts.setLang(id, lang);
  }

  setPassword(id: string, passwordHash: string): Promise<void> {
    return this.accounts.setPassword(id, passwordHash);
  }

  markVerified(id: string, email: string): Promise<boolean> {
    return this.accounts.markVerified(id, email);
  }
}
