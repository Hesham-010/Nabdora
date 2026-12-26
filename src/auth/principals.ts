import type { Lang } from '../i18n/messages.js';
import type { Permission } from './permissions.js';

/** The signed-in dashboard user, loaded from the database on every request. */
export interface AuthUser {
  kind: 'user';
  id: string;
  sessionId: string;
  nameAr: string;
  nameEn: string | null;
  isSuperAdmin: boolean;
  /** Null for the super admin. */
  clinicId: string | null;
  /** The clinics whose data this user may touch. Pass it to services and repositories. */
  clinicIds: string[];
  /**
   * The clinics whose roles, specializations and services this user may see: a
   * branch uses those of its main clinic, and changes them only when `clinicIds` has it.
   */
  roleClinicIds: string[];
  role: { id: string; name: string } | null;
  permissions: Permission[];
  mustChangePassword: boolean;
}

/** The signed-in website patient. */
export interface AuthPatient {
  kind: 'patient';
  id: string;
  sessionId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  lang: Lang;
}
