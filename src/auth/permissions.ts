import type { MessageKey } from '../i18n/messages.js';

/** Permissions of a clinic, by section. A new feature adds its section here. */
export const clinicSections = {
  // Management
  clinic: ['view', 'update'],
  branches: ['view', 'viewAll', 'create', 'update', 'disable'],
  users: ['view', 'create', 'update', 'disable', 'resetPassword'],
  roles: ['view', 'create', 'update', 'delete'],
  specializations: ['view', 'update'],
  services: ['view', 'create', 'update', 'delete'],

  // Reception
  patients: ['view', 'create', 'update', 'delete'],
  appointments: ['view', 'create', 'update', 'cancel'],
  doctorSchedules: ['view', 'update'],

  // Medical
  medicalHistory: ['view', 'update'],
  visits: ['view', 'create', 'update'],
  treatmentPlans: ['view', 'create', 'update'],

  // Dental
  dentalChart: ['view', 'update'],

  // Money
  payments: ['view', 'create', 'discount', 'refund'],
} as const;

/** Only the super admin has these. No clinic role can hold them. */
export const platformSections = {
  platform: [
    'viewClinics',
    'createClinic',
    'disableClinic',
    'approveClinic',
    'updateClinic',
    'viewNotifications',
    'updateNotifications',
    'viewSpecializations',
    'updateSpecializations',
  ],
} as const;

type Keys<T extends Record<string, readonly string[]>> = {
  [S in keyof T & string]: `${S}.${T[S][number]}`;
}[keyof T & string];
export type ClinicPermission = Keys<typeof clinicSections>;
export type Permission = ClinicPermission | Keys<typeof platformSections>;

const keysOf = (sections: Record<string, readonly string[]>) =>
  Object.entries(sections).flatMap(([section, actions]) =>
    actions.map((action) => `${section}.${action}`),
  );

export const clinicPermissions = keysOf(clinicSections) as ClinicPermission[];

/** The owner's alone, not even the super admin's: a role holding one of these could give itself everything else. */
const ownerOnly: ClinicPermission[] = [
  'roles.create',
  'roles.update',
  'roles.delete',
];

/** What the owner can put in a role. */
export const grantablePermissions = clinicPermissions.filter(
  (permission) => !ownerOnly.includes(permission),
);

export const superAdminPermissions = [
  ...grantablePermissions,
  ...keysOf(platformSections),
] as Permission[];

/** These are about the whole clinic, so they need `branches.viewAll` beside them. */
const wholeClinicOnly: string[] = ['branches.create', 'branches.disable'];

export const lacksViewAll = (permissions: string[]): boolean =>
  !permissions.includes('branches.viewAll') &&
  permissions.some((key) => wholeClinicOnly.includes(key));

/** The roles a new clinic starts with, besides the owner. The owner edits the copies in the database. */
export const defaultRoles = {
  'role.manager': grantablePermissions.filter(
    (permission) =>
      ![
        'clinic.update',
        'branches.viewAll',
        'branches.create',
        'branches.disable',
        'specializations.update',
      ].includes(permission),
  ),
  'role.doctor': [
    'specializations.view',
    'services.view',
    'patients.view',
    'patients.create',
    'patients.update',
    'appointments.view',
    'appointments.create',
    'appointments.update',
    'appointments.cancel',
    'doctorSchedules.view',
    'medicalHistory.view',
    'medicalHistory.update',
    'visits.view',
    'visits.create',
    'visits.update',
    'treatmentPlans.view',
    'treatmentPlans.create',
    'treatmentPlans.update',
    'dentalChart.view',
    'dentalChart.update',
  ],
  'role.receptionist': [
    'specializations.view',
    'services.view',
    'patients.view',
    'patients.create',
    'patients.update',
    'appointments.view',
    'appointments.create',
    'appointments.update',
    'appointments.cancel',
    'doctorSchedules.view',
    'treatmentPlans.view',
    'payments.view',
    'payments.create',
  ],
  'role.accountant': [
    'specializations.view',
    'services.view',
    'patients.view',
    'treatmentPlans.view',
    'payments.view',
    'payments.create',
    'payments.refund',
  ],
} satisfies Partial<Record<MessageKey, ClinicPermission[]>>;

/** What a stored role allows. Keys that were removed from this file are ignored. */
export const permissionsOf = (role: {
  isOwner: boolean;
  permissions: string[];
}): ClinicPermission[] =>
  role.isOwner
    ? clinicPermissions
    : grantablePermissions.filter(
        (key) =>
          role.permissions.includes(key) &&
          !(wholeClinicOnly.includes(key) && lacksViewAll(role.permissions)),
      );
