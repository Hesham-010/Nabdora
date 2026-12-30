import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import { IfSent, IsDay, IsMoment, IsText } from '../../auth/contact.js';
import type { AuthUser } from '../../auth/principals.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ListQueryDto, ToArray } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { User } from '../../users/user.entity.js';
import {
  type AppointmentStatus,
  appointmentStatuses,
  type BookingRules,
} from '../appointment.entities.js';
import type { Conflict } from '../services/appointment-conflicts.service.js';
import {
  type AppointmentDetails,
  appointmentList,
  type SamePerson,
} from '../services/appointments.service.js';
import { type VisitType, visitTypes } from '../../visits/visit.entities.js';
import { toNames } from '../../visits/dashboard/visits.dto.js';
import type { FreeDays } from '../services/availability.service.js';

/** Both the website and the dashboard look for free times by these. */
export class SlotQueryDto {
  @IsUUID()
  clinicSpecializationId: string;

  /** Left out, every doctor of the specialization. */
  @IsOptional()
  @IsUUID()
  doctorId?: string;

  /** The first day. Left out, today. */
  @IsOptional()
  @IsDay()
  from?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(31)
  days: number = 7;
}

const IsMinutes = (): PropertyDecorator => (target, key) => {
  for (const rule of [IsInt(), Min(5), Max(480)]) rule(target, key);
};

export class DashboardSlotQueryDto extends SlotQueryDto {
  /** The main clinic or a branch. Left out, every place the user sees. */
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  /** For a long treatment. Left out, the length of a visit in the doctor's times. */
  @IsOptional()
  @Type(() => Number)
  @IsMinutes()
  minutes?: number;
}

export class AppointmentListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @IsUUID()
  clinicSpecializationId?: string;

  @IsOptional()
  @IsUUID()
  patientId?: string;

  /** The next visits that were chosen in this one. */
  @IsOptional()
  @IsUUID()
  followUpOfVisitId?: string;

  @IsOptional()
  @IsIn(visitTypes)
  type?: VisitType;

  @IsOptional()
  @ToArray()
  @IsIn(appointmentStatuses, { each: true })
  status?: AppointmentStatus[];

  /** The doctor's day of work: what is after midnight belongs to the day before. */
  @IsOptional()
  @IsDay()
  day?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  before?: string;

  @IsOptional()
  @IsIn(sortOptions(appointmentList.sort))
  declare sort?: string;
}

/** The soonest comes first. */
export class ConflictListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @IsIn(['startsAt'])
  declare sort?: string;
}

export class CreateAppointmentDto {
  /** The place: the main clinic or a branch. */
  @IsUUID()
  clinicId: string;

  @IsUUID()
  clinicSpecializationId: string;

  @IsUUID()
  doctorId: string;

  @IsUUID()
  patientId: string;

  @IsIn(visitTypes)
  type: VisitType;

  @IsMoment()
  startsAt: Date;

  /** Left out, the length of a visit in the doctor's times. */
  @IfSent()
  @IsMinutes()
  minutes?: number;

  /** After OUTSIDE_DOCTOR_HOURS: book it anyway. */
  @IfSent()
  @IsBoolean()
  allowOutsideHours?: boolean;

  @IsOptional()
  @IsUUID()
  serviceId?: string | null;

  /** Why the patient comes. */
  @IsOptional()
  @IsText(500)
  reason?: string | null;

  /** The visit whose doctor chose this time. With `followUp` only. */
  @IsOptional()
  @IsUUID()
  followUpOfVisitId?: string | null;
}

export class UpdateAppointmentDto {
  @IfSent()
  @IsUUID()
  clinicId?: string;

  @IfSent()
  @IsUUID()
  doctorId?: string;

  @IfSent()
  @IsIn(visitTypes)
  type?: VisitType;

  @IfSent()
  @IsMoment()
  startsAt?: Date;

  @IfSent()
  @IsMinutes()
  minutes?: number;

  @IfSent()
  @IsBoolean()
  allowOutsideHours?: boolean;

  /** Null clears it. */
  @IsOptional()
  @IsUUID()
  serviceId?: string | null;
}

export class SamePersonDto {
  /** One of the old files that GET returned. */
  @IsUUID()
  patientId: string;
}

export class CancelAppointmentDto {
  /** For the staff: the patient is told of the cancellation without it. */
  @IsText(300)
  reason: string;

  /** The patient asked for it, by phone for example. */
  @IfSent()
  @IsBoolean()
  byPatient?: boolean;
}

export class CancelManyDto extends CancelAppointmentDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  ids: string[];
}

export class BookingSettingsDto {
  @IfSent()
  @IsBoolean()
  isOnline?: boolean;

  @IfSent()
  @IsInt()
  @Min(0)
  @Max(168)
  minNoticeHours?: number;

  @IfSent()
  @IsInt()
  @Min(1)
  @Max(180)
  maxDaysAhead?: number;

  @IfSent()
  @IsInt()
  @Min(0)
  @Max(168)
  changeUntilHours?: number;
}

export const toSlotsResponse = ({
  days,
  doctors,
  places,
}: FreeDays & { places: Clinic[] }) =>
  days.map(({ day, clinicId, doctorId, slots }) => ({
    day,
    clinic: toNames(places.find(({ id }) => id === clinicId)!),
    doctor: toNames(doctors.get(doctorId) as User),
    slots,
  }));

export const toAppointmentResponse = (
  details: AppointmentDetails,
  user: AuthUser,
) => {
  const { patient, service, bookedBy, specialization } = details;
  const { row: appointment } = details;
  return {
    id: appointment.id,
    status: appointment.status,
    type: appointment.type,
    startsAt: appointment.startsAt,
    endsAt: appointment.endsAt,
    day: appointment.workDay,
    followUpOfVisitId: appointment.followUpOfVisitId,
    isOutsideHours: appointment.isOutsideHours,
    clinic: toNames(details.place),
    doctor: toNames(details.doctor),
    clinicSpecializationId: appointment.clinicSpecializationId,
    specialization: toNames(specialization),
    service: service && toNames(service),
    patient: {
      id: patient.id,
      fileNumber: patient.fileNumber,
      name: patient.name,
      // Left out, not null: null would say that the patient has no phone.
      ...(user.permissions.includes('patients.viewContact') && {
        phone: patient.phone ?? patient.guardianPhone,
      }),
    },
    ...(user.permissions.includes('visits.view') && {
      reason: appointment.reason,
    }),
    isOnline: appointment.bookedByAccountId !== null,
    bookedBy: bookedBy && toNames(bookedBy),
    cancelledAt: appointment.cancelledAt,
    isPatientCancel: appointment.isPatientCancel,
    cancelReason: appointment.cancelReason,
    createdAt: appointment.createdAt,
  };
};

/** Enough to ask the patient, and no more: the file may be of another branch. */
export const toSamePersonResponse = ({
  patient,
  place,
  isSameBirthDate,
}: SamePerson) => ({
  id: patient.id,
  fileNumber: patient.fileNumber,
  name: patient.name,
  isSameBirthDate,
  clinic: toNames(place),
});

export const toConflictResponse = (
  { details, reasons }: Conflict,
  user: AuthUser,
) => ({ ...toAppointmentResponse(details, user), conflicts: reasons });

export const toSettingsResponse = ({
  isOnline,
  minNoticeHours,
  maxDaysAhead,
  changeUntilHours,
}: BookingRules) => ({
  isOnline,
  minNoticeHours,
  maxDaysAhead,
  changeUntilHours,
});
