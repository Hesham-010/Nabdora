import { HttpStatus } from '@nestjs/common';
import { Policy } from '@nestjs/authorization';
import { AppException } from '../errors/app.exception.js';
import type { Permission } from './permissions.js';
import type { AuthPatient, AuthUser } from './principals.js';

/** Answers `@RequirePermission()`. */
@Policy()
export class PermissionPolicy {
  has(user: AuthUser | AuthPatient | null, permission: Permission): boolean {
    if (user?.kind !== 'user') return false;
    if (user.mustChangePassword) {
      throw new AppException(HttpStatus.FORBIDDEN, 'PASSWORD_CHANGE_REQUIRED');
    }
    return user.permissions.includes(permission);
  }
}
