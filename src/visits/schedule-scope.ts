import { HttpStatus } from '@nestjs/common';
import type { AuthUser } from '../auth/principals.js';
import type { Clinic } from '../clinics/clinic.entity.js';
import { AppException } from '../errors/app.exception.js';

/** Whose day a dashboard user sees: the appointments and the queue, without anything medical. */
export interface ScheduleScope {
  userId: string;
  mainClinicId: string;
  /** The main clinic and its branches, for their names. */
  family: Clinic[];
  /** Whether they see the other doctors, with `appointments.viewAll`. */
  seesAll: boolean;
  /** The places where they see everyone. The others, only as the doctor themselves. */
  places: string[];
}

export function scopeOf(
  user: Pick<AuthUser, 'id' | 'clinicIds' | 'roleClinicIds' | 'permissions'>,
  family: Clinic[],
): ScheduleScope {
  const seesAll = user.permissions.includes('appointments.viewAll');
  return {
    userId: user.id,
    mainClinicId: user.roleClinicIds[0],
    family,
    seesAll,
    places: seesAll ? user.clinicIds : [],
  };
}

/** With themselves in any branch, or with any doctor in the places where they see everyone. */
export function assertMayBook(
  { userId, family, seesAll, places }: ScheduleScope,
  clinicId: string | undefined,
  doctorId: string,
): void {
  const isOwn = doctorId === userId;
  const allowed = isOwn ? family.map(({ id }) => id) : places;
  if (!isOwn && !seesAll) {
    throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN');
  }
  if (clinicId !== undefined && !allowed.includes(clinicId)) {
    throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
  }
}
