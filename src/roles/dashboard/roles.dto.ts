import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Trim } from '../../auth/contact.js';
import {
  type ClinicPermission,
  grantablePermissions,
  permissionsOf,
} from '../../auth/permissions.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import type { Role } from '../role.entity.js';

export class RoleListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsIn(['name', '-name', 'createdAt', '-createdAt'])
  declare sort?: string;
}

export class CreateRoleDto {
  /** A main clinic, or a branch of the one that gets the role. */
  @IsUUID()
  clinicId: string;

  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name: string;

  @IsArray()
  @ArrayUnique()
  @IsIn(grantablePermissions, { each: true })
  permissions: ClinicPermission[];
}

export class UpdateRoleDto {
  // Not @IsOptional(): it would let null through to a required column.
  @ValidateIf((dto: UpdateRoleDto) => dto.name !== undefined)
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name?: string;

  @ValidateIf((dto: UpdateRoleDto) => dto.permissions !== undefined)
  @IsArray()
  @ArrayUnique()
  @IsIn(grantablePermissions, { each: true })
  permissions?: ClinicPermission[];
}

export const toRoleResponse = (role: Role) => ({
  id: role.id,
  clinicId: role.clinicId,
  name: role.name,
  isOwner: role.isOwner,
  permissions: permissionsOf(role),
});
