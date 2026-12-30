import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import type { PatientAccount } from '../../patient-accounts/patient-account.entity.js';
import { PatientAccountsService } from '../../patient-accounts/services/patient-accounts.service.js';
import type { PatientAccountLink } from '../patient.entities.js';
import { PatientAccountLinksRepository } from '../patient-records.repositories.js';
import { PatientAccessService } from './patient-access.service.js';

export interface LinkedAccount {
  link: PatientAccountLink;
  account: PatientAccount;
}

/** The website accounts that see a file. Booking on the website makes them, with the appointments module. */
@Injectable()
export class PatientLinksService {
  constructor(
    private readonly links: PatientAccountLinksRepository,
    private readonly accounts: PatientAccountsService,
    private readonly access: PatientAccessService,
  ) {}

  async list(user: AuthUser, id: string): Promise<LinkedAccount[]> {
    const patient = await this.access.open(user, id);
    const links = await this.links.findOf(patient, { createdAt: 'ASC' });
    const accounts = await this.accounts.findByIds(
      links.map(({ accountId }) => accountId),
    );
    return links.map((link) => ({
      link,
      account: accounts.find((account) => account.id === link.accountId)!,
    }));
  }

  /** The file closes to the account from its next request. */
  detach(user: AuthUser, id: string, accountId: string): Promise<void> {
    return this.access.change(
      user,
      id,
      async (manager, patient) => {
        if (!(await this.links.detach(manager, patient, accountId))) {
          throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
        }
        return [undefined, { action: 'accountDetached', targetId: accountId }];
      },
      { archived: true },
    );
  }
}
