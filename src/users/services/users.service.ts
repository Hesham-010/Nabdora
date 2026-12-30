import { randomBytes } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { PasswordHasher, SessionService } from '@nestjs/authentication';
import {
  DataSource,
  type EntityManager,
  type QueryDeepPartialEntity,
} from 'typeorm';
import {
  type ClinicPermission,
  permissionsOf,
  superAdminPermissions,
} from '../../auth/permissions.js';
import type { AuthUser } from '../../auth/principals.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { onConstraint } from '../../errors/on-constraint.js';
import type { Role } from '../../roles/role.entity.js';
import { RolesService } from '../../roles/services/roles.service.js';
import type {
  CreateUserDto,
  UpdateUserDto,
  UserListDto,
} from '../dashboard/users.dto.js';
import type { User } from '../user.entity.js';
import { UsersRepository } from '../users.repository.js';

export const userList: ListConfig = {
  alias: 'user',
  filters: {
    clinicId: { column: 'user.clinicId', op: 'eq' },
    roleId: { column: 'user.roleId', op: 'eq' },
  },
  search: ['user.nameAr', 'user.nameEn', 'user.phone'],
  sort: { name: 'user.nameAr', createdAt: 'user.createdAt' },
  defaultSort: '-createdAt',
};

const nameOf = ({ id, nameAr, nameEn }: Clinic) => ({ id, nameAr, nameEn });

/** Shown once to whoever creates or resets the account. The user must replace it. */
export interface TemporaryPassword {
  temporaryPassword: string;
}

@Injectable()
export class UsersService {
  constructor(
    private readonly users: UsersRepository,
    private readonly roles: RolesService,
    private readonly clinics: ClinicsService,
    private readonly hasher: PasswordHasher,
    private readonly sessions: SessionService,
    private readonly dataSource: DataSource,
  ) {}

  /** Null when the user or the clinic is disabled: the request is then refused with 401. */
  async loadAuthUser(id: string, sessionId: string): Promise<AuthUser | null> {
    const user = await this.users.findSelf(id);
    if (!user || user.disabledAt) return null;
    const common = {
      kind: 'user' as const,
      id,
      sessionId,
      nameAr: user.nameAr,
      nameEn: user.nameEn,
      isSuperAdmin: user.isSuperAdmin,
      clinicId: user.clinicId,
      mustChangePassword: user.mustChangePassword,
    };
    if (user.isSuperAdmin) {
      const clinicIds = await this.clinics.allIds();
      return {
        ...common,
        clinic: null,
        mainClinic: null,
        clinicIds,
        roleClinicIds: clinicIds,
        role: null,
        permissions: superAdminPermissions,
      };
    }
    const access = await this.clinics.accessOf(user.clinicId);
    if (!access) return null;
    const { clinic, mainClinic, family } = access;
    const roleClinicIds = [mainClinic.id];
    const role = await this.roles.get(roleClinicIds, user.roleId);
    const permissions = permissionsOf(role);
    return {
      ...common,
      clinic: nameOf(clinic),
      mainClinic: clinic.parentId ? nameOf(mainClinic) : null,
      clinicIds: permissions.includes('branches.viewAll')
        ? family.map((place) => place.id)
        : [clinic.id],
      roleClinicIds,
      role: { id: role.id, name: role.name },
      permissions,
    };
  }

  /** The user's id, or null for a wrong phone, a wrong password and a disabled account alike. */
  async verifyPassword(
    phone: string,
    password: string,
  ): Promise<string | null> {
    const user = await this.users.findByPhone(phone);
    // Always hashes, so the time taken does not tell which phones have accounts.
    const valid = await this.hasher.verify(password, user?.passwordHash);
    if (!user || !valid || user.disabledAt) return null;
    if (user.isSuperAdmin) return user.id;
    if (await this.clinics.accessOf(user.clinicId)) return user.id;
    if (await this.clinics.isUnconfirmed(user.clinicId)) {
      throw new AppException(HttpStatus.FORBIDDEN, 'EMAIL_UNVERIFIED');
    }
    return null;
  }

  async changeOwnPassword(
    user: AuthUser,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const own = await this.users.findSelf(user.id);
    if (!(await this.hasher.verify(currentPassword, own?.passwordHash))) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'WRONG_CURRENT_PASSWORD');
    }
    if (currentPassword === newPassword) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'SAME_PASSWORD');
    }
    await this.users.setOwnPassword(
      user.id,
      await this.hasher.hash(newPassword),
      false,
    );
    await this.sessions.revokeAll(user.id, { except: user.sessionId });
  }

  list(user: AuthUser, query: UserListDto): Promise<[User[], number]> {
    return this.users.list(user.clinicIds, query, userList);
  }

  /** For a list of doctors: whoever sees it may not search phones. */
  listAmong(
    clinicIds: string[],
    ids: string[],
    query: ListQueryDto,
  ): Promise<[User[], number]> {
    return this.users.listAmong(clinicIds, ids, query, {
      ...userList,
      filters: {},
      search: ['user.nameAr', 'user.nameEn'],
      defaultSort: 'name',
    });
  }

  /** Of these users, the disabled ones too: for the names in old records. */
  findAll(
    clinicIds: string[],
    ids: string[],
    manager?: EntityManager,
  ): Promise<User[]> {
    return this.users.findAll(clinicIds, ids, manager);
  }

  /** Of these users, the ones that are not disabled, by name. */
  findActive(clinicIds: string[], ids: string[]): Promise<User[]> {
    return this.users.findActive(clinicIds, ids);
  }

  async create(
    actor: AuthUser,
    dto: CreateUserDto,
  ): Promise<{ user: User } & TemporaryPassword> {
    await this.roleFor(actor, dto.clinicId, dto.roleId);
    await this.clinics.assertOpen(dto.clinicId);
    await this.assertPhoneFree(dto.phone);
    const { temporaryPassword, passwordHash } = await this.newPassword();
    const user = await this.users.insert(actor.clinicIds, {
      ...dto,
      passwordHash,
    });
    return { user, temporaryPassword };
  }

  /** The first owner of a new clinic, in the transaction that creates it. */
  async createOwner(
    manager: EntityManager,
    owner: Pick<User, 'nameAr' | 'phone' | 'clinicId' | 'roleId'> &
      Partial<Pick<User, 'nameEn' | 'email' | 'mustChangePassword'>>,
    passwordHash: string,
  ): Promise<User> {
    return this.users
      .insertWith(manager, { ...owner, passwordHash })
      .catch(onConstraint({ users_phone_key: 'PHONE_TAKEN' }));
  }

  async update(actor: AuthUser, id: string, dto: UpdateUserDto): Promise<User> {
    const { user, role } = await this.findManageable(actor, id);
    const clinicId = dto.clinicId ?? user.clinicId;
    const roleId = dto.roleId ?? user.roleId;
    const moves = clinicId !== user.clinicId || roleId !== user.roleId;
    if (moves) {
      if (actor.id === id) {
        throw new AppException(HttpStatus.FORBIDDEN, 'CANNOT_CHANGE_SELF');
      }
      await this.roleFor(actor, clinicId, roleId);
    }
    if (clinicId !== user.clinicId) await this.clinics.assertOpen(clinicId);
    if (dto.phone !== undefined && dto.phone !== user.phone) {
      await this.assertPhoneFree(dto.phone);
    }
    const changes: QueryDeepPartialEntity<User> = { ...dto };
    if (dto.email !== undefined && dto.email !== user.email) {
      changes.emailVerifiedAt = null;
    }
    await this.save(actor, user, role, changes, roleId !== user.roleId);
    return (await this.findManageable(actor, id)).user;
  }

  async disable(actor: AuthUser, id: string): Promise<void> {
    const { user, role } = await this.findManageable(actor, id);
    if (actor.id === id) {
      throw new AppException(HttpStatus.FORBIDDEN, 'CANNOT_CHANGE_SELF');
    }
    await this.save(actor, user, role, { disabledAt: new Date() }, true);
    await this.sessions.revokeAll(id);
  }

  async enable(actor: AuthUser, id: string): Promise<void> {
    await this.findManageable(actor, id);
    await this.users.update(actor.clinicIds, id, { disabledAt: null });
  }

  /** For a forgotten password. Signs the user out everywhere. */
  async resetPassword(actor: AuthUser, id: string): Promise<TemporaryPassword> {
    await this.findManageable(actor, id);
    if (actor.id === id) {
      throw new AppException(HttpStatus.FORBIDDEN, 'CANNOT_CHANGE_SELF');
    }
    const { temporaryPassword, passwordHash } = await this.newPassword();
    await this.users.update(actor.clinicIds, id, {
      passwordHash,
      mustChangePassword: true,
    });
    await this.sessions.revokeAll(id);
    return { temporaryPassword };
  }

  /** The active owners of a main clinic. */
  async ownersOf(mainClinicId: string): Promise<User[]> {
    const { id } = await this.roles.ownerRoleOf(mainClinicId);
    return this.users.findByRole(id);
  }

  /** The active staff who may do this with the data of a place: its own, and the main clinic's with `branches.viewAll`. */
  async staffWith(
    mainClinicId: string,
    placeId: string,
    permission: ClinicPermission,
  ): Promise<User[]> {
    const [here, everywhere] = await Promise.all([
      this.roles.rolesWith(mainClinicId, [permission]),
      this.roles.rolesWith(mainClinicId, [permission, 'branches.viewAll']),
    ]);
    const family = await this.clinics.familyIds(mainClinicId);
    return (await this.users.findStaff(family)).filter(
      ({ clinicId, roleId }) =>
        everywhere.includes(roleId) ||
        (clinicId === placeId && here.includes(roleId)),
    );
  }

  superAdmins(): Promise<User[]> {
    return this.users.findSuperAdmins();
  }

  findByPhone(phone: string): Promise<User | null> {
    return this.users.findByPhone(phone);
  }

  findByVerifiedEmail(email: string): Promise<User | null> {
    return this.users.findByVerifiedEmail(email);
  }

  /** With a password the person chose. */
  setPassword(id: string, passwordHash: string): Promise<void> {
    return this.users.setOwnPassword(id, passwordHash, false);
  }

  /**
   * Null when the account has another email now. `newClinicId` is set when this
   * opens a clinic that registered itself.
   */
  async markVerified(
    id: string,
    email: string,
  ): Promise<{ newClinicId: string | null } | null> {
    const user = await this.users.findSelf(id);
    if (!user || user.email !== email) return null;
    return this.dataSource
      .transaction(async (manager) => {
        // The clinic first, as in the transaction that deletes old registrations.
        const opened =
          user.clinicId && (await this.clinics.confirm(manager, user.clinicId));
        if (!(await this.users.markVerified(manager, id, email))) {
          throw new AppException(HttpStatus.BAD_REQUEST, 'INVALID_LINK');
        }
        return { newClinicId: opened ? user.clinicId : null };
      })
      .catch(onConstraint({ users_verified_email_key: 'EMAIL_TAKEN' }));
  }

  /** The accounts of registrations nobody confirmed. */
  deleteOf(manager: EntityManager, clinicIds: string[]): Promise<void> {
    return this.users.deleteWith(manager, clinicIds);
  }

  /** From the server's command line only. Run again with the same phone, it resets a forgotten password. */
  async saveSuperAdmin(
    manager: EntityManager,
    phone: string,
    name: string,
  ): Promise<TemporaryPassword> {
    const { temporaryPassword, passwordHash } = await this.newPassword();
    const existing = await this.users.findByPhone(phone);
    if (existing && !existing.isSuperAdmin) {
      throw new AppException(HttpStatus.CONFLICT, 'PHONE_TAKEN');
    }
    if (existing) {
      await this.users.setOwnPassword(existing.id, passwordHash, true);
      await this.sessions.revokeAll(existing.id);
    } else {
      await this.users.insertWith(manager, {
        phone,
        nameAr: name,
        isSuperAdmin: true,
        passwordHash,
      });
    }
    return { temporaryPassword };
  }

  async newPassword(): Promise<TemporaryPassword & { passwordHash: string }> {
    const temporaryPassword = randomBytes(12).toString('base64url');
    return {
      temporaryPassword,
      passwordHash: await this.hasher.hash(temporaryPassword),
    };
  }

  async assertPhoneFree(phone: string): Promise<void> {
    if (await this.users.findByPhone(phone)) {
      throw new AppException(HttpStatus.CONFLICT, 'PHONE_TAKEN');
    }
  }

  /** Checks that the actor may give this role in this clinic. */
  private async roleFor(
    actor: AuthUser,
    clinicId: string,
    roleId: string,
  ): Promise<Role> {
    const mainId = await this.clinics.mainIdOf(actor.clinicIds, clinicId);
    const role = await this.roles.get([mainId], roleId);
    this.roles.assertWithin(actor, role);
    if (role.isOwner && clinicId !== mainId) {
      throw new AppException(HttpStatus.CONFLICT, 'OWNER_NEEDS_MAIN_CLINIC');
    }
    return role;
  }

  private async findManageable(actor: AuthUser, id: string) {
    const user = await this.users.findById(actor.clinicIds, id);
    if (!user) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    const role = await this.roles.get(actor.roleClinicIds, user.roleId);
    this.roles.assertWithin(actor, role);
    return { user, role };
  }

  private async save(
    actor: AuthUser,
    user: User,
    role: Role,
    changes: QueryDeepPartialEntity<User>,
    removesOwner: boolean,
  ): Promise<void> {
    if (role.isOwner && removesOwner && !user.disabledAt) {
      if (
        !(await this.users.updateUnlessLastOwner(
          actor.clinicIds,
          user,
          changes,
        ))
      ) {
        throw new AppException(HttpStatus.CONFLICT, 'LAST_OWNER');
      }
      return;
    }
    await this.users.updateOrMove(actor.clinicIds, user.id, changes);
  }
}
