import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { RolesService } from '../../roles/services/roles.service.js';
import type { User } from '../../users/user.entity.js';
import {
  type TemporaryPassword,
  UsersService,
} from '../../users/services/users.service.js';
import type { CreateClinicDto } from '../dashboard/platform-clinics.dto.js';

@Injectable()
export class PlatformService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly clinics: ClinicsService,
    private readonly roles: RolesService,
    private readonly users: UsersService,
  ) {}

  /** A clinic never exists without its roles and its owner. */
  async createClinic({
    owner,
    ...names
  }: CreateClinicDto): Promise<
    { clinic: Clinic; owner: User } & TemporaryPassword
  > {
    await this.users.assertPhoneFree(owner.phone);
    const { temporaryPassword, passwordHash } = await this.users.newPassword();
    return this.dataSource.transaction(async (manager) => {
      const clinic = await this.clinics.createMain(manager, names);
      const role = await this.roles.createDefaults(manager, clinic.id);
      const user = await this.users.createOwner(
        manager,
        { ...owner, clinicId: clinic.id, roleId: role.id },
        passwordHash,
      );
      return { clinic, owner: user, temporaryPassword };
    });
  }
}
