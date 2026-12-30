import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsPhoneNumber,
  IsUUID,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import type { AuthUser } from '../../auth/principals.js';
import { IfSent, IsDay, IsText, ToPhone } from '../../auth/contact.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ListQueryDto, ToBoolean } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { User } from '../../users/user.entity.js';
import {
  type ActivityAction,
  activityActions,
  genders,
  type MedicalItem,
  type PatientActivity,
} from '../patient.entities.js';
import {
  type ActivityNames,
  activityList,
} from '../services/patient-activity.service.js';
import type { FollowingDoctor } from '../services/patient-doctors.service.js';
import type { LinkedAccount } from '../services/patient-links.service.js';
import {
  type PatientDetails,
  patientList,
  type PatientRow,
} from '../services/patients.service.js';

const MAX_FILE_NUMBER = 2_147_483_647;

/** "Mona  Ali" and "Mona Ali" are one name. */
export const OneSpace = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value,
  );

export class PatientListDto extends ListQueryDto {
  /** The main clinic or a branch. */
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_FILE_NUMBER)
  fileNumber?: number;

  @IsOptional()
  @IsIn(genders)
  gender?: string;

  @ToBoolean()
  @IsBoolean()
  archived: boolean = false;

  @IsOptional()
  @IsISO8601({ strict: true })
  createdFrom?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  createdBefore?: string;

  @IsOptional()
  @IsIn(sortOptions(patientList.sort))
  declare sort?: string;
}

/** Null clears a field. */
class PatientFieldsDto {
  /** Required unless the guardian has one. */
  @IsOptional()
  @ToPhone()
  @IsPhoneNumber()
  phone?: string | null;

  @IsOptional()
  @ToPhone()
  @IsPhoneNumber()
  secondPhone?: string | null;

  /** True when only the year is known: send its first day. */
  @IfSent()
  @IsBoolean()
  isBirthDateEstimated?: boolean;

  @IsOptional()
  @IsText(30)
  oldFileNumber?: string | null;

  @IsOptional()
  @IsText(300)
  address?: string | null;

  @IsOptional()
  @IsText(2000)
  adminNotes?: string | null;

  /** The three of the guardian are required under 18. */
  @IsOptional()
  @OneSpace()
  @IsText(120)
  guardianName?: string | null;

  @IsOptional()
  @IsText(60)
  guardianRelation?: string | null;

  @IsOptional()
  @ToPhone()
  @IsPhoneNumber()
  guardianPhone?: string | null;
}

export class CreatePatientDto extends PatientFieldsDto {
  /** Where the patient goes. Left out, it is the place of whoever adds them. */
  @IfSent()
  @IsUUID()
  clinicId?: string;

  @OneSpace()
  @IsText(120)
  name: string;

  @IsIn(genders)
  gender: (typeof genders)[number];

  @IsDay()
  birthDate: string;

  /** After POSSIBLE_DUPLICATE or PATIENT_IN_ANOTHER_BRANCH: it really is someone else. */
  @IfSent()
  @IsBoolean()
  isNewPerson?: boolean;
}

export class UpdatePatientDto extends PatientFieldsDto {
  @IfSent()
  @OneSpace()
  @IsText(120)
  name?: string;

  @IfSent()
  @IsIn(genders)
  gender?: (typeof genders)[number];

  @IfSent()
  @IsDay()
  birthDate?: string;
}

/** One of the two, and the whole number. */
export class TransferLookupDto {
  @ValidateIf((dto: TransferLookupDto) => dto.fileNumber === undefined)
  @ToPhone()
  @IsPhoneNumber()
  phone?: string;

  @IfSent()
  @IsInt()
  @Min(1)
  @Max(MAX_FILE_NUMBER)
  fileNumber?: number;
}

export class TransferDto {
  /** The place the patient goes to from now on. */
  @IsUUID()
  clinicId: string;
}

export class AddDoctorDto {
  @IsUUID()
  userId: string;
}

export class MergeDto {
  /** The file that empties into this one and is archived. */
  @IsUUID()
  duplicateId: string;
}

export class ActivityListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  userId?: string;

  @IsOptional()
  @IsIn(activityActions)
  action?: ActivityAction;

  @IsOptional()
  @IsIn(sortOptions(activityList.sort))
  declare sort?: string;
}

const toPlace = ({ id, nameAr, nameEn }: Clinic) => ({ id, nameAr, nameEn });

export const toStaffName = (user: User | undefined) =>
  user ? { id: user.id, nameAr: user.nameAr, nameEn: user.nameEn } : null;

/** What the staff of another branch sees before a transfer. */
export const toTransferResponse = ({ patient, place }: PatientRow) => ({
  id: patient.id,
  fileNumber: patient.fileNumber,
  name: patient.name,
  clinic: toPlace(place),
});

export const toPatientResponse = (
  { patient, place }: PatientRow,
  user: AuthUser,
) => ({
  id: patient.id,
  fileNumber: patient.fileNumber,
  oldFileNumber: patient.oldFileNumber ?? null,
  name: patient.name,
  gender: patient.gender,
  birthDate: patient.birthDate,
  isBirthDateEstimated: patient.isBirthDateEstimated,
  // Left out, not null: null would say that the patient has no phone.
  ...(user.permissions.includes('patients.viewContact') && {
    phone: patient.phone,
    secondPhone: patient.secondPhone,
    address: patient.address,
    guardianPhone: patient.guardianPhone,
  }),
  guardianName: patient.guardianName,
  guardianRelation: patient.guardianRelation,
  clinic: toPlace(place),
  archivedAt: patient.archivedAt,
  mergedIntoId: patient.mergedIntoId,
  createdAt: patient.createdAt,
});

const toAlert = ({ id, section, name, note }: MedicalItem) => ({
  id,
  section,
  name,
  note,
});

export const toPatientDetails = (details: PatientDetails, user: AuthUser) => ({
  ...toPatientResponse(details, user),
  adminNotes: details.patient.adminNotes,
  firstClinicId: details.patient.firstClinicId,
  hasConsent: details.hasConsent,
  canChange: details.canChange,
  ...(details.alerts && { alerts: details.alerts.map(toAlert) }),
});

export const toDoctorResponse = ({ period, doctor }: FollowingDoctor) => ({
  userId: period.userId,
  nameAr: doctor?.nameAr ?? null,
  nameEn: doctor?.nameEn ?? null,
  startedAt: period.startedAt,
  endedAt: period.endedAt,
});

export const toAccountResponse = (
  { link, account }: LinkedAccount,
  user: AuthUser,
) => ({
  accountId: account.id,
  name: account.name,
  ...(user.permissions.includes('patients.viewContact') && {
    email: account.email,
  }),
  linkedAt: link.createdAt,
});

export const toActivityResponse = (
  activity: PatientActivity,
  { staff, places }: ActivityNames,
) => {
  const placeOf = (id: string | null) => {
    const place = places.find((clinic) => clinic.id === id);
    return place ? toPlace(place) : null;
  };
  return {
    id: activity.id,
    action: activity.action,
    fields: activity.fields,
    targetId: activity.targetId,
    /** Null when the patient did it, on the website. */
    user: toStaffName(staff.get(activity.userId)),
    accountId: activity.accountId,
    fromClinic: placeOf(activity.fromClinicId),
    toClinic: placeOf(activity.toClinicId),
    createdAt: activity.createdAt,
  };
};
