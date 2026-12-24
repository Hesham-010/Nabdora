import { applyDecorators } from '@nestjs/common';
import { Authenticate } from '@nestjs/authentication';
import { Can } from '@nestjs/authorization';
import { PermissionPolicy } from './permission.policy.js';
import type { Permission } from './permissions.js';
import { PatientAuthStrategy } from './strategies/patient-auth.strategy.js';
import { UserAuthStrategy } from './strategies/user-auth.strategy.js';

// Every route needs one of these, or @Public(). A route with none answers 403.

/** A dashboard route that needs this permission. */
export const RequirePermission = (permission: Permission) =>
  applyDecorators(
    Authenticate({ providers: [UserAuthStrategy] }),
    Can(PermissionPolicy, 'has', () => [permission]),
  );

/** A dashboard route for any signed-in user, such as "my profile". */
export const SignedInUser = () =>
  applyDecorators(
    Authenticate({ providers: [UserAuthStrategy] }),
    Can.Anyone(),
  );

/** A website route for a signed-in patient with a confirmed email. */
export const SignedInPatient = ({ verifiedEmail = true } = {}) =>
  applyDecorators(
    Authenticate({ providers: [PatientAuthStrategy], verifiedEmail }),
    Can.Anyone(),
  );
