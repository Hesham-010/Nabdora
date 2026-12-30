import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  type ClinicPermission,
  defaultRoles,
  lacksViewAll,
  permissionsOf,
} from '../../auth/permissions.js';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { translate } from '../../i18n/translate.js';
import type {
  CreateRoleDto,
  RoleListDto,
  UpdateRoleDto,
} from '../dashboard/roles.dto.js';
import type { Role } from '../role.entity.js';
import { RolesRepository } from '../roles.repository.js';

export const roleList: ListConfig = {
  alias: 'role',
  filters: { clinicId: { column: 'role.clinicId', op: 'eq' } },
  search: ['role.name'],
  sort: { name: 'role.name', createdAt: 'role.createdAt' },
  defaultSort: 'createdAt',
};

@Injectable()
export class RolesService {
  constructor(
    private readonly roles: RolesRepository,
    private readonly clinics: ClinicsService,
  ) {}

  list(user: AuthUser, query: RoleListDto): Promise<[Role[], number]> {
    return this.roles.list(user.roleClinicIds, query, roleList);
  }

  async create(user: AuthUser, dto: CreateRoleDto): Promise<Role> {
    const clinicId = await this.clinics.mainIdOf(user.clinicIds, dto.clinicId);
    assertComplete(dto.permissions);
    await this.assertNameFree(clinicId, dto.name);
    return this.roles.insert(user.clinicIds, { ...dto, clinicId });
  }

  async update(user: AuthUser, id: string, dto: UpdateRoleDto): Promise<Role> {
    const role = await this.findEditable(user, id);
    if (dto.permissions) assertComplete(dto.permissions);
    if (dto.name !== undefined && dto.name !== role.name) {
      await this.assertNameFree(role.clinicId, dto.name);
    }
    await this.roles.update(user.clinicIds, id, { ...dto });
    return this.get(user.clinicIds, id);
  }

  async delete(user: AuthUser, id: string): Promise<void> {
    await this.findEditable(user, id);
    // The foreign key on users answers RECORD_IN_USE while anyone holds the role.
    await this.roles.delete(user.clinicIds, id);
  }

  async get(clinicIds: string[], id: string): Promise<Role> {
    const role = await this.roles.findById(clinicIds, id);
    if (!role) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return role;
  }

  /** The roles of a main clinic that hold all of these permissions. */
  async rolesWith(
    mainClinicId: string,
    permissions: ClinicPermission[],
  ): Promise<string[]> {
    return (await this.roles.findAll(mainClinicId))
      .filter((role) => {
        const own = permissionsOf(role);
        return permissions.every((permission) => own.includes(permission));
      })
      .map(({ id }) => id);
  }

  async ownerRoleOf(mainClinicId: string): Promise<Role> {
    const role = await this.roles.findOwner(mainClinicId);
    if (!role) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return role;
  }

  /** The roles of registrations nobody confirmed. */
  deleteOf(manager: EntityManager, clinicIds: string[]): Promise<void> {
    return this.roles.deleteWith(manager, clinicIds);
  }

  /**
   * Nobody gives a role, or manages an account, with more permissions than
   * their own: a manager could otherwise reset the owner's password and sign in as them.
   */
  assertWithin(user: AuthUser, role: Role): void {
    if (user.isSuperAdmin) return;
    if (!permissionsOf(role).every((key) => user.permissions.includes(key))) {
      throw new AppException(HttpStatus.FORBIDDEN, 'ROLE_ABOVE_YOURS');
    }
  }

  /** The roles of a new clinic. Returns the owner's. */
  async createDefaults(
    manager: EntityManager,
    clinicId: string,
  ): Promise<Role> {
    const [owner] = await this.roles.insertAll(manager, [
      {
        clinicId,
        name: translate('ar', 'role.owner'),
        isOwner: true,
        permissions: [],
      },
      ...Object.entries(defaultRoles).map(([key, permissions]) => ({
        clinicId,
        name: translate('ar', key as keyof typeof defaultRoles),
        isOwner: false,
        permissions,
      })),
    ]);
    return owner;
  }

  private async findEditable(user: AuthUser, id: string): Promise<Role> {
    const role = await this.get(user.clinicIds, id);
    if (role.isOwner) {
      throw new AppException(HttpStatus.CONFLICT, 'OWNER_ROLE_FIXED');
    }
    return role;
  }

  private async assertNameFree(clinicId: string, name: string): Promise<void> {
    if (await this.roles.existsByName([clinicId], name)) {
      throw new AppException(HttpStatus.CONFLICT, 'ROLE_NAME_TAKEN');
    }
  }
}

function assertComplete(permissions: string[]): void {
  if (lacksViewAll(permissions)) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'NEEDS_VIEW_ALL_BRANCHES');
  }
}
