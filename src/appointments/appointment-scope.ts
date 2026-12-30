import type { AuthUser } from '../auth/principals.js';
import type { Clinic } from '../clinics/clinic.entity.js';

/** Which appointments of the clinic a dashboard user sees. */
export interface AppointmentScope {
  userId: string;
  mainClinicId: string;
  /** The main clinic and its branches, for their names. */
  family: Clinic[];
  /** The places whose every appointment they see. Without `appointments.viewAll`, none: only their own, as a doctor in any branch. */
  places: string[];
}

export const scopeOf = (
  user: Pick<AuthUser, 'id' | 'clinicIds' | 'roleClinicIds' | 'permissions'>,
  family: Clinic[],
): AppointmentScope => ({
  userId: user.id,
  mainClinicId: user.roleClinicIds[0],
  family,
  places: user.permissions.includes('appointments.viewAll')
    ? user.clinicIds
    : [],
});
