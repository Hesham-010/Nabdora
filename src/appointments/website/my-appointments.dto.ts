import { Type } from 'class-transformer';
import {
  IsIn,
  IsISO8601,
  IsObject,
  IsOptional,
  IsPhoneNumber,
  IsUUID,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  IfSent,
  IsDay,
  IsMoment,
  IsText,
  ToPhone,
} from '../../auth/contact.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ListQueryDto } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import type { Lang } from '../../i18n/messages.js';
import { localize } from '../../i18n/translate.js';
import { OneSpace } from '../../patients/dashboard/patients.dto.js';
import { genders } from '../../patients/patient.entities.js';
import { toMedication } from '../../visits/dashboard/visits.dto.js';
import {
  type MyVisit,
  visitList,
} from '../../visits/services/visits.service.js';
import type { Appointment } from '../appointment.entities.js';
import { SlotQueryDto } from '../dashboard/appointments.dto.js';
import type { FreeDays } from '../services/availability.service.js';
import {
  type MyAppointment,
  myAppointmentList,
} from '../services/my-appointments.service.js';

export class WebsiteSlotQueryDto extends SlotQueryDto {
  /** A main clinic, for all its places, or one branch. */
  @IsUUID()
  clinicId: string;
}

/** Someone who has no file in this clinic yet. */
export class NewPersonDto {
  @OneSpace()
  @IsText(120)
  name: string;

  /** Required unless the guardian has one. */
  @IsOptional()
  @ToPhone()
  @IsPhoneNumber()
  phone?: string;

  @IsIn(genders)
  gender: (typeof genders)[number];

  @IsDay()
  birthDate: string;

  /** The three of the guardian are required under 18. */
  @IsOptional()
  @OneSpace()
  @IsText(120)
  guardianName?: string;

  @IsOptional()
  @IsText(60)
  guardianRelation?: string;

  @IsOptional()
  @ToPhone()
  @IsPhoneNumber()
  guardianPhone?: string;
}

export class BookDto {
  /** The place of the slot: the main clinic or a branch. */
  @IsUUID()
  clinicId: string;

  @IsUUID()
  clinicSpecializationId: string;

  @IsUUID()
  doctorId: string;

  /** The start of one of the free slots. */
  @IsMoment()
  startsAt: Date;

  /** One of `website/my-files` in this clinic. Instead of `person`. */
  @IfSent()
  @IsUUID()
  patientId?: string;

  /** Someone new. Instead of `patientId`. */
  @ValidateIf((dto: BookDto) => dto.patientId === undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => NewPersonDto)
  person?: NewPersonDto;

  @IsOptional()
  @IsUUID()
  serviceId?: string;

  /** Why the patient comes, for the doctor. */
  @IsOptional()
  @IsText(500)
  reason?: string;
}

export class ChangeMyAppointmentDto {
  @IsMoment()
  startsAt: Date;

  /** Left out, the same doctor. */
  @IfSent()
  @IsUUID()
  doctorId?: string;
}

export class MyVisitListDto extends ListQueryDto {
  @IsOptional()
  @IsIn(sortOptions(visitList.sort))
  declare sort?: string;
}

export class MyAppointmentListDto extends ListQueryDto {
  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  before?: string;

  @IsOptional()
  @IsIn(sortOptions(myAppointmentList.sort))
  declare sort?: string;
}

const toNamed = (
  lang: Lang,
  { id, nameAr, nameEn }: { id: string; nameAr: string; nameEn: string | null },
) => ({ id, name: localize(lang, nameAr, nameEn) });

export const toWebsiteSlots = (
  {
    isOnline,
    days,
    doctors,
    places,
  }: FreeDays & { places: Clinic[]; isOnline: boolean },
  lang: Lang,
) => ({
  /** False: the website shows the clinic's phone instead. */
  isOnline,
  days: days.map(({ day, clinicId, doctorId, slots }) => ({
    day,
    place: toNamed(
      lang,
      places.find(({ id }) => id === clinicId)!,
    ),
    doctor: toNamed(lang, doctors.get(doctorId)!),
    slots,
  })),
});

/** Without the complaint, the examination and the internal notes, and without a diagnosis that the doctor has not told them yet. */
export const toMyVisit = (
  { next, medications, ...details }: MyVisit & { next: Appointment | null },
  lang: Lang,
) => {
  const { row: visit } = details;
  return {
    id: visit.id,
    type: visit.type,
    day: visit.day,
    place: toNamed(lang, details.place),
    specialization: toNamed(lang, details.specialization),
    doctor: toNamed(lang, details.doctor),
    diagnosis: visit.isDiagnosisHidden ? null : visit.diagnosis,
    medications: medications.map(toMedication),
    instructions: visit.instructions,
    nextAppointment: next && { id: next.id, startsAt: next.startsAt },
  };
};

/** Without the reason of a cancellation, who recorded it, or anything else of the staff. */
export const toMyAppointment = (
  { details, canCancel, canChange }: MyAppointment,
  lang: Lang,
) => {
  const { row: appointment, patient, service } = details;
  return {
    id: appointment.id,
    status: appointment.status,
    type: appointment.type,
    startsAt: appointment.startsAt,
    endsAt: appointment.endsAt,
    clinic: {
      ...toNamed(lang, details.mainClinic),
      slug: details.mainClinic.slug,
    },
    place: {
      ...toNamed(lang, details.place),
      phone: details.place.phone,
      address: localize(lang, details.place.addressAr, details.place.addressEn),
      mapUrl: details.place.mapUrl,
    },
    clinicSpecializationId: appointment.clinicSpecializationId,
    specialization: toNamed(lang, details.specialization),
    doctor: toNamed(lang, details.doctor),
    service: service && toNamed(lang, service),
    patient: { id: patient.id, name: patient.name },
    // What the staff wrote is theirs.
    reason: appointment.bookedByAccountId ? appointment.reason : null,
    canCancel,
    canChange,
  };
};
