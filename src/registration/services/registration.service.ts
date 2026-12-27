import {
  HttpStatus,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { DataSource } from 'typeorm';
import { StaffEmailsService } from '../../auth/services/staff-emails.service.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import {
  ClinicsService,
  type NewClinic,
} from '../../clinics/services/clinics.service.js';
import { AppException } from '../../errors/app.exception.js';
import { RolesService } from '../../roles/services/roles.service.js';
import type { User } from '../../users/user.entity.js';
import { UsersService } from '../../users/services/users.service.js';
import type { RegisterClinicDto } from '../dashboard/registration.dto.js';

const HOUR = 60 * 60 * 1000;
const UNCONFIRMED_DAYS = 7;

type NewOwner = Pick<User, 'nameAr' | 'phone'> &
  Partial<Pick<User, 'nameEn' | 'email' | 'mustChangePassword'>>;

/** The one way to open a clinic, whether its owner or the super admin does it. */
@Injectable()
export class RegistrationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RegistrationService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly dataSource: DataSource,
    private readonly clinics: ClinicsService,
    private readonly roles: RolesService,
    private readonly users: UsersService,
    private readonly emails: StaffEmailsService,
    private readonly hasher: PasswordHasher,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.deleteExpired().catch((error: Error) =>
        this.logger.error('Could not delete old registrations', error.stack),
      );
    }, HOUR).unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }

  async register({
    clinicNameAr,
    clinicNameEn,
    slug,
    password,
    ...owner
  }: RegisterClinicDto): Promise<{ clinic: Clinic; owner: User }> {
    if (await this.users.findByVerifiedEmail(owner.email)) {
      throw new AppException(HttpStatus.CONFLICT, 'EMAIL_TAKEN');
    }
    return this.open(
      {
        nameAr: clinicNameAr,
        nameEn: clinicNameEn,
        slug,
        confirmedAt: null,
        selfRegistered: true,
      },
      { ...owner, mustChangePassword: false },
      await this.hasher.hash(password),
    );
  }

  /** A clinic never exists without its roles and its owner. */
  async open(
    data: NewClinic,
    ownerData: NewOwner,
    passwordHash: string,
  ): Promise<{ clinic: Clinic; owner: User }> {
    await this.users.assertPhoneFree(ownerData.phone);
    const opened = await this.dataSource.transaction(async (manager) => {
      const clinic = await this.clinics.createMain(manager, data);
      const role = await this.roles.createDefaults(manager, clinic.id);
      const owner = await this.users.createOwner(
        manager,
        { ...ownerData, clinicId: clinic.id, roleId: role.id },
        passwordHash,
      );
      return { clinic, owner };
    });
    await this.emails.sendVerification(opened.owner);
    return opened;
  }

  /** A registration nobody confirmed must not hold a phone number or a link for good. */
  async deleteExpired(): Promise<void> {
    const before = new Date(Date.now() - UNCONFIRMED_DAYS * 24 * HOUR);
    await this.dataSource.transaction(async (manager) => {
      const ids = await this.clinics.lockUnconfirmed(manager, before);
      if (ids.length === 0) return;
      await this.users.deleteOf(manager, ids);
      await this.roles.deleteOf(manager, ids);
      await this.clinics.deleteUnconfirmed(manager, ids);
    });
  }
}
