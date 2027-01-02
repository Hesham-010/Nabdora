import type { AuthUser } from '../auth/principals.js';
import type { Clinic } from '../clinics/clinic.entity.js';

/** Which patients of the clinic a dashboard user sees. */
export interface PatientScope {
  userId: string;
  mainClinicId: string;
  /** The main clinic and its branches, for their names. */
  family: Clinic[];
  /** The places whose every patient they see. Without `patients.viewAll`, none: only the patients they follow. */
  places: string[];
  /** Where they may open a new file. */
  placesToAdd: string[];
  /** Where they may bring a patient, with `patients.transfer`. */
  placesToMove: string[];
}

export function scopeOf(
  user: Pick<
    AuthUser,
    'id' | 'clinicId' | 'clinicIds' | 'roleClinicIds' | 'permissions'
  >,
  family: Clinic[],
): PatientScope {
  const [mainClinicId] = user.roleClinicIds;
  const isAtMain = user.clinicId === mainClinicId;
  // An account of the main clinic sees every patient, even without `branches.viewAll` (owner's decision).
  const reach = isAtMain ? family.map(({ id }) => id) : user.clinicIds;
  return {
    userId: user.id,
    mainClinicId,
    family,
    places: user.permissions.includes('patients.viewAll') ? reach : [],
    placesToAdd: reach,
    placesToMove: isAtMain ? reach : [user.clinicId!],
  };
}

/** SQL for other modules: whether the patient in this column is now in one of `:places`. */
export const patientIn = (column: string): string =>
  `EXISTS (SELECT 1 FROM patients seen WHERE seen.id = ${column} AND seen.clinic_id = ANY(:places))`;

/** SQL for other modules: whether the user may open the file of the patient in this column. It needs `:places` and `:userId`. */
export const patientVisible = (column: string): string =>
  `(${patientIn(column)} OR EXISTS (SELECT 1 FROM patient_doctors follower WHERE follower.patient_id = ${column} AND follower.user_id = :userId))`;
