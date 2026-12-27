import { Injectable } from '@nestjs/common';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ImageResponse } from '../../files/services/files.service.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { RegistrationService } from '../../registration/services/registration.service.js';
import type { User } from '../../users/user.entity.js';
import {
  type TemporaryPassword,
  UsersService,
} from '../../users/services/users.service.js';
import type {
  ClinicListDto,
  CreateClinicDto,
} from '../dashboard/platform-clinics.dto.js';

export interface ClinicRow {
  clinic: Clinic;
  branchesCount: number;
}

@Injectable()
export class PlatformService {
  constructor(
    private readonly registration: RegistrationService,
    private readonly clinics: ClinicsService,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
  ) {}

  async listClinics(query: ClinicListDto): Promise<[ClinicRow[], number]> {
    const [rows, total] = await this.clinics.listMain(query);
    return [await this.withCounts(rows), total];
  }

  /** What the super admin reads before approving it. */
  async getClinic(
    id: string,
  ): Promise<ClinicRow & { logo: ImageResponse | null; owners: User[] }> {
    const clinic = await this.clinics.getMain(id);
    const [row] = await this.withCounts([clinic]);
    return {
      ...row,
      logo: await this.clinics.logoOf(clinic),
      owners: await this.users.ownersOf(id),
    };
  }

  /** Approved from the start: the super admin knows whom it is for. */
  async createClinic({
    owner: ownerData,
    ...data
  }: CreateClinicDto): Promise<
    { clinic: Clinic; owner: User } & TemporaryPassword
  > {
    const { temporaryPassword, passwordHash } = await this.users.newPassword();
    const opened = await this.registration.open(
      { ...data, approvedAt: new Date() },
      ownerData,
      passwordHash,
    );
    return { ...opened, temporaryPassword };
  }

  async approveClinic(id: string): Promise<void> {
    if (!(await this.clinics.approve(id))) return;
    const { nameAr } = await this.clinics.getMain(id);
    for (const owner of await this.users.ownersOf(id)) {
      await this.notifications.send({
        type: 'clinicApproved',
        to: { accountId: owner.id, email: owner.email ?? undefined },
        clinicId: id,
        params: { clinic: nameAr },
      });
    }
  }

  async setSlug(id: string, slug: string | null): Promise<ClinicRow> {
    const [row] = await this.withCounts([await this.clinics.setSlug(id, slug)]);
    return row;
  }

  private async withCounts(clinics: Clinic[]): Promise<ClinicRow[]> {
    const counts = await this.clinics.countBranches(
      clinics.map(({ id }) => id),
    );
    return clinics.map((clinic) => ({
      clinic,
      branchesCount: counts.get(clinic.id) ?? 0,
    }));
  }
}
