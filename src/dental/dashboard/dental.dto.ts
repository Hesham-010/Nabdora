import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsUUID,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IfSent, IsText } from '../../auth/contact.js';
import { toStaffName } from '../../patients/dashboard/patients.dto.js';
import {
  allTeeth,
  type EffectKind,
  effectKinds,
  isEffect,
  type RecordKind,
  recordKinds,
  type Surface,
  surfaces,
} from '../chart.js';
import type { DentalRecord, ServiceEffect } from '../dental.entities.js';
import type {
  Chart,
  RecordsDetails,
} from '../services/dental-chart.service.js';

class RecordDto {
  @IsIn(recordKinds)
  kind: RecordKind;

  /** FDI numbers. One, or those of a bridge. */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(16)
  @ArrayUnique()
  @IsIn(allTeeth, { each: true })
  teeth: number[];

  /** The false teeth of a bridge, and never all of it. */
  @ValidateIf(({ kind }: RecordDto) => kind === 'bridge')
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsIn(allTeeth, { each: true })
  pontics?: number[];

  /** Of decay, a fracture, a filling or a sealant. */
  @IfSent()
  @IsArray()
  @ArrayUnique()
  @IsIn(surfaces, { each: true })
  surfaces?: Surface[];

  @ValidateIf(({ kind }: RecordDto) => kind === 'mobility')
  @IsInt()
  @Min(1)
  @Max(3)
  grade?: number;

  /** Of a treatment: done in this clinic, or before it. */
  @ValidateIf(({ kind }: RecordDto) => isEffect(kind))
  @IsBoolean()
  isHere?: boolean;

  @IsOptional()
  @IsText(500)
  note?: string | null;
}

class ClosingDto {
  @IsUUID()
  recordId: string;

  /** Not true any more, or never was. */
  @IsIn(['resolved', 'mistake'])
  reason: 'resolved' | 'mistake';

  @IsOptional()
  @IsText(500)
  note?: string | null;
}

/** Everything the doctor recorded by hand in the visit. What a plan did is added by itself. */
export class DentalRecordsDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RecordDto)
  records: RecordDto[];

  /** Of earlier visits. */
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique(({ recordId }: ClosingDto) => recordId)
  @ValidateNested({ each: true })
  @Type(() => ClosingDto)
  closed: ClosingDto[];
}

export class EffectDto {
  /** Null for a service that changes no tooth, such as cleaning. */
  @ValidateIf(({ effect }: EffectDto) => effect !== null)
  @IsIn(effectKinds)
  effect: EffectKind | null;
}

export const toEffect = ({ serviceId, effect }: ServiceEffect) => ({
  serviceId,
  effect,
});

const toRecord = (
  record: DentalRecord,
  { visits, staff }: Pick<RecordsDetails, 'visits' | 'staff'>,
) => {
  const visitOf = (id: string) => {
    const { day, doctorId } = visits.get(id)!;
    return { id, day, doctor: toStaffName(staff.get(doctorId)) };
  };
  return {
    id: record.id,
    kind: record.kind,
    teeth: record.teeth,
    pontics: record.pontics,
    surfaces: record.surfaces,
    grade: record.grade,
    isHere: record.isHere,
    note: record.note,
    stepId: record.stepId,
    visit: visitOf(record.visitId),
    closed: record.closedVisitId
      ? {
          reason: record.closeReason,
          note: record.closeNote,
          visit: visitOf(record.closedVisitId),
        }
      : null,
  };
};

export const toHistory = (details: RecordsDetails) =>
  details.records.map((record) => toRecord(record, details));

export const toChart = (chart: Chart) => ({
  records: toHistory(chart),
  conflicts: chart.conflicts,
  // Left out, not empty: empty would say that nothing is planned.
  ...(chart.planned && {
    planned: chart.planned.map(({ step, plan, effect }) => ({
      planId: step.planId,
      stepId: step.id,
      status: step.acceptedAt
        ? 'accepted'
        : plan.presentedAt
          ? 'offered'
          : 'draft',
      nameAr: step.nameAr,
      nameEn: step.nameEn,
      teeth: step.teeth,
      surfaces: step.surfaces,
      effect,
    })),
  }),
});
