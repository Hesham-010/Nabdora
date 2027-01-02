import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { IfSent, IsText } from '../../auth/contact.js';
import type { AuthUser } from '../../auth/principals.js';
import { ListQueryDto, ToArray } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import { toStaffName } from '../../patients/dashboard/patients.dto.js';
import type { RecordDetails } from '../services/record-details.service.js';
import { type VisitDetails, visitList } from '../services/visits.service.js';
import {
  type Visit,
  type VisitMedication,
  type VisitStatus,
  type VisitType,
  visitTypes,
} from '../visit.entities.js';

const listed = ['waiting', 'inProgress', 'done', 'left'] as const;

export class QueueDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @ToArray()
  @IsIn(listed, { each: true })
  status?: VisitStatus[];

  /** Always by the time of the appointment, and then by arrival. */
  @IsOptional()
  @IsIn(['arrivedAt'])
  declare sort?: string;
}

export class WalkInDto {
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

  /** Why the patient came. */
  @IsOptional()
  @IsText(500)
  reason?: string | null;
}

export class VisitListDto extends ListQueryDto {
  @IsUUID()
  patientId: string;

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
  @IsIn(visitTypes)
  type?: VisitType;

  @IsOptional()
  @ToArray()
  @IsIn(listed, { each: true })
  status?: VisitStatus[];

  @IsOptional()
  @IsIn(sortOptions(visitList.sort))
  declare sort?: string;
}

class MedicationDto {
  @IsText(200)
  name: string;

  @IsOptional()
  @IsText(200)
  dosage?: string | null;

  @IsOptional()
  @IsText(200)
  duration?: string | null;

  @IsOptional()
  @IsText(500)
  note?: string | null;
}

class DoneServiceDto {
  @IsUUID()
  serviceId: string;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity: number = 1;

  /** Of one, in piasters. For a service without a fixed price. Null leaves it to the invoice. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  price?: number | null;
}

/** Null clears a field. The limits of the numbers catch a slip of the finger, not an illness. */
export class UpdateVisitDto {
  @IfSent()
  @IsIn(visitTypes)
  type?: VisitType;

  /** An earlier visit of the same patient. With `followUp` only. */
  @IsOptional()
  @IsUUID()
  followUpOfId?: string | null;

  @IsOptional()
  @IsText(5000)
  complaint?: string | null;

  /** Blood pressure, always with `diastolic`. */
  @IsOptional()
  @IsInt()
  @Min(40)
  @Max(300)
  systolic?: number | null;

  @IsOptional()
  @IsInt()
  @Min(20)
  @Max(200)
  diastolic?: number | null;

  @IsOptional()
  @IsInt()
  @Min(20)
  @Max(300)
  pulse?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(30)
  @Max(45)
  temperature?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.3)
  @Max(500)
  weightKg?: number | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(20)
  @Max(260)
  heightCm?: number | null;

  @IsOptional()
  @IsText(10_000)
  examination?: string | null;

  @IsOptional()
  @IsText(5000)
  diagnosis?: string | null;

  /** From the patient, on the website. */
  @IfSent()
  @IsBoolean()
  isDiagnosisHidden?: boolean;

  /** For the patient, on the website too. */
  @IsOptional()
  @IsText(5000)
  instructions?: string | null;

  /** Never for the patient. */
  @IsOptional()
  @IsText(5000)
  internalNotes?: string | null;

  /** The whole prescription, in order. */
  @IfSent()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => MedicationDto)
  medications?: MedicationDto[];

  /** Everything that was done, except what comes from a treatment plan. */
  @IfSent()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique(({ serviceId }: DoneServiceDto) => serviceId)
  @ValidateNested({ each: true })
  @Type(() => DoneServiceDto)
  services?: DoneServiceDto[];
}

export class AddendumDto {
  @IsText(5000)
  body: string;
}

export class DiagnosisVisibilityDto {
  @IsBoolean()
  isHidden: boolean;
}

export const toNames = ({
  id,
  nameAr,
  nameEn,
}: {
  id: string;
  nameAr: string;
  nameEn: string | null;
}) => ({ id, nameAr, nameEn });

const toHeader = ({
  row: visit,
  place,
  doctor,
  patient,
  specialization,
}: RecordDetails<Visit>) => ({
  id: visit.id,
  status: visit.status,
  type: visit.type,
  day: visit.day,
  clinic: toNames(place),
  doctor: toNames(doctor),
  clinicSpecializationId: visit.clinicSpecializationId,
  specialization: toNames(specialization),
  patient: {
    id: patient.id,
    fileNumber: patient.fileNumber,
    name: patient.name,
  },
  appointmentId: visit.appointmentId,
  bookedAt: visit.bookedAt,
  arrivedAt: visit.arrivedAt,
  startedAt: visit.startedAt,
  endedAt: visit.endedAt,
});

/** Whoever runs the day sees it without `visits.view`, so nothing medical is here. */
export const toQueueItem = (details: RecordDetails<Visit>, user: AuthUser) => ({
  ...toHeader(details),
  // Left out, not null: null would say that the patient gave no reason.
  ...(user.permissions.includes('visits.view') && {
    reason: details.row.reason,
  }),
});

export const toVisitItem = (details: RecordDetails<Visit>) => ({
  ...toHeader(details),
  followUpOfId: details.row.followUpOfId,
  diagnosis: details.row.diagnosis,
});

export const toMedication = ({
  name,
  dosage,
  duration,
  note,
}: VisitMedication) => ({ name, dosage, duration, note });

export const toVisitResponse = ({
  medications,
  services,
  addenda,
  staff,
  ...details
}: VisitDetails) => {
  const { row: visit } = details;
  return {
    ...toVisitItem(details),
    reason: visit.reason,
    complaint: visit.complaint,
    systolic: visit.systolic,
    diastolic: visit.diastolic,
    pulse: visit.pulse,
    temperature: visit.temperature,
    weightKg: visit.weightKg,
    heightCm: visit.heightCm,
    examination: visit.examination,
    isDiagnosisHidden: visit.isDiagnosisHidden,
    instructions: visit.instructions,
    internalNotes: visit.internalNotes,
    medications: medications.map(toMedication),
    services: services.map(
      ({ serviceId, nameAr, nameEn, quantity, price, stepId }) => ({
        serviceId,
        nameAr,
        nameEn,
        quantity,
        price,
        /** Of a treatment plan: it changes with the work of the plan. */
        stepId,
      }),
    ),
    addenda: addenda.map(({ id, body, createdBy, createdAt }) => ({
      id,
      body,
      createdBy: toStaffName(staff.get(createdBy)),
      createdAt,
    })),
    updatedAt: visit.updatedAt,
  };
};
