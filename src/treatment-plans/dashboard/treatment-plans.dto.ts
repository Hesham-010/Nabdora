import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsMilitaryTime,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { IfSent, IsDay, IsText } from '../../auth/contact.js';
import { ListQueryDto, ToArray } from '../../database/list-query.dto.js';
import { sortOptions } from '../../database/list-query.js';
import { toStaffName } from '../../patients/dashboard/patients.dto.js';
import { toNames } from '../../visits/dashboard/visits.dto.js';
import {
  type PlanDetails,
  planList,
  type WholePlan,
} from '../services/treatment-plans.service.js';
import {
  type Food,
  foods,
  type PlanMedication,
  type PlanStatus,
  planStatuses,
  type PlanStep,
  type PlanWork,
  type Route,
  routes,
} from '../treatment-plan.entities.js';

export class PlanListDto extends ListQueryDto {
  @IsOptional()
  @IsUUID()
  patientId?: string;

  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;

  @IsOptional()
  @IsUUID()
  clinicSpecializationId?: string;

  @IsOptional()
  @ToArray()
  @IsIn(planStatuses, { each: true })
  status?: PlanStatus[];

  @IsOptional()
  @IsIn(sortOptions(planList.sort))
  declare sort?: string;
}

/** Always the oldest plan first. */
export class StalledListDto extends ListQueryDto {
  @IsOptional()
  @IsIn(['createdAt'])
  declare sort?: string;
}

class PlanTextDto {
  @IsOptional()
  @IsText(2000)
  goal?: string | null;

  /** For the patient, on the website too. */
  @IsOptional()
  @IsText(5000)
  instructions?: string | null;

  /** Never for the patient. */
  @IsOptional()
  @IsText(5000)
  internalNotes?: string | null;
}

export class CreatePlanDto extends PlanTextDto {
  @IsUUID()
  patientId: string;

  @IsUUID()
  clinicSpecializationId: string;

  @IsText(200)
  title: string;
}

/** Null clears a field. */
export class UpdatePlanDto extends PlanTextDto {
  @IfSent()
  @IsText(200)
  title?: string;
}

class NewMedicationDto {
  /** With its strength. */
  @IsText(200)
  name: string;

  @IsOptional()
  @IsText(200)
  dosage?: string | null;

  /** On Egypt's clock. Every 8 hours is three of them. */
  @IfSent()
  @IsArray()
  @ArrayMaxSize(24)
  @ArrayUnique()
  @IsMilitaryTime({ each: true })
  times?: string[];

  /** 0 is Sunday. Left out, every day. */
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  weekdays?: number[] | null;

  /** Without times, and never reminded of. */
  @IfSent()
  @IsBoolean()
  asNeeded?: boolean;

  @IsOptional()
  @IsIn(foods)
  food?: Food | null;

  @IsOptional()
  @IsIn(routes)
  route?: Route | null;

  /** How to take it, for the patient. */
  @IsOptional()
  @IsText(1000)
  instructions?: string | null;

  /** Left out, today. */
  @IfSent()
  @IsDay()
  startsOn?: string;

  /** Left out, it goes on until the doctor stops it. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(3650)
  days?: number | null;
}

export class AddMedicationsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => NewMedicationDto)
  medications: NewMedicationDto[];
}

class StepTextDto {
  /** Of one, in piasters, as in a visit. Null leaves it to the invoice. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100_000_000)
  price?: number | null;

  @IfSent()
  @IsInt()
  @Min(0)
  @Max(1000)
  position?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  phase?: number | null;

  /** The days to wait before each. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(730)
  gapDays?: number | null;

  /** FDI numbers, in a dental specialization only, as are the surfaces. */
  @IfSent()
  @IsArray()
  @ArrayMaxSize(16)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(11, { each: true })
  @Max(85, { each: true })
  teeth?: number[];

  @IfSent()
  @IsArray()
  @ArrayMaxSize(5)
  @ArrayUnique()
  @IsString({ each: true })
  surfaces?: string[];

  /** The patient sees it. */
  @IsOptional()
  @IsText(500)
  note?: string | null;
}

class NewStepDto extends StepTextDto {
  @IsUUID()
  serviceId: string;

  @IsInt()
  @Min(1)
  @Max(100)
  quantity: number = 1;
}

export class AddStepsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => NewStepDto)
  steps: NewStepDto[];
}

export class UpdateStepDto extends StepTextDto {
  @IfSent()
  @IsUUID()
  serviceId?: string;

  @IfSent()
  @IsInt()
  @Min(1)
  @Max(100)
  quantity?: number;
}

export class AcceptDto {
  /** Of the plan the patient saw. */
  @IsInt()
  @Min(1)
  version: number;

  /** Left out, every step that waits for the patient. */
  @IfSent()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  stepIds?: string[];
}

export class RejectDto {
  @IsOptional()
  @IsText(500)
  reason?: string | null;
}

export class PlanReasonDto {
  @IsText(500)
  reason: string;
}

export class CancelStepDto extends PlanReasonDto {
  /** The money was settled, such as by a refund, and the invoice keeps the step. */
  @IfSent()
  @IsBoolean()
  allowInvoiced: boolean = false;
}

export class PlanDoctorDto {
  @IsUUID()
  doctorId: string;
}

class WorkDto {
  @IsUUID()
  stepId: string;

  /** 0 is work that did not finish one. It needs a note. */
  @IsInt()
  @Min(0)
  @Max(100)
  quantity: number = 1;

  @ValidateIf(
    ({ quantity, note }: WorkDto) => quantity === 0 || (note ?? null) !== null,
  )
  @IsText(1000)
  note?: string | null;
}

/** Everything the visit did of the plans. An empty list clears it. */
export class PlanWorkDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique(({ stepId }: WorkDto) => stepId)
  @ValidateNested({ each: true })
  @Type(() => WorkDto)
  work: WorkDto[];
}

/** How many were done, with those of a visit that is still open. */
export const doneOf = ({ id }: PlanStep, work: PlanWork[]): number =>
  work
    .filter(({ stepId }) => stepId === id)
    .reduce((total, { quantity }) => total + quantity, 0);

export const stepStatusOf = (step: PlanStep, done: number) =>
  step.cancelledAt
    ? 'cancelled'
    : !step.acceptedAt
      ? 'offered'
      : done < step.quantity
        ? 'accepted'
        : 'done';

/** What the patient agreed to pay: only what was done of a cancelled step. */
function agreedOf({ steps, work }: PlanDetails) {
  const accepted = steps
    .filter(({ acceptedAt }) => acceptedAt)
    .map((step) => {
      const done = doneOf(step, work);
      return { ...step, done, count: step.cancelledAt ? done : step.quantity };
    });
  const sum = (key: 'done' | 'count') =>
    accepted.reduce((total, one) => total + (one.price ?? 0) * one[key], 0);
  return {
    total: sum('count'),
    done: sum('done'),
    /** The invoice sets the price of some steps, so the total is not final. */
    hasUnpriced: accepted.some(({ price, count }) => price === null && count),
  };
}

export const toPlanMedication = (medication: PlanMedication) => ({
  id: medication.id,
  name: medication.name,
  dosage: medication.dosage,
  times: medication.times.map((time) => time.slice(0, 5)).sort(),
  weekdays: medication.weekdays,
  asNeeded: medication.asNeeded,
  food: medication.food,
  route: medication.route,
  instructions: medication.instructions,
  startsOn: medication.startsOn,
  endsOn: medication.endsOn,
  stoppedAt: medication.stoppedAt,
});

export const toPlanItem = (details: PlanDetails) => {
  const { row: plan, place, doctor, patient, specialization } = details;
  const live = details.steps.filter(({ cancelledAt }) => !cancelledAt);
  return {
    id: plan.id,
    status: details.status,
    title: plan.title,
    clinic: toNames(place),
    doctor: toNames(doctor),
    clinicSpecializationId: plan.clinicSpecializationId,
    specialization: toNames(specialization),
    patient: {
      id: patient.id,
      fileNumber: patient.fileNumber,
      name: patient.name,
    },
    medicationCount: details.medications.length,
    progress: {
      total: live.reduce((total, { quantity }) => total + quantity, 0),
      done: live.reduce((total, step) => total + doneOf(step, details.work), 0),
    },
    presentedAt: plan.presentedAt,
    createdAt: plan.createdAt,
  };
};

export const toPlanResponse = ({ staff, money, ...details }: WholePlan) => {
  const { row: plan } = details;
  return {
    ...toPlanItem(details),
    version: plan.version,
    goal: plan.goal,
    instructions: plan.instructions,
    internalNotes: plan.internalNotes,
    closedAt: plan.rejectedAt ?? plan.stoppedAt ?? plan.finishedAt,
    closedBy: toStaffName(staff.get(plan.closedBy)),
    closeReason: plan.closeReason,
    medications: details.medications.map((one) => ({
      ...toPlanMedication(one),
      createdBy: toStaffName(staff.get(one.createdBy)),
      createdAt: one.createdAt,
      stoppedBy: toStaffName(staff.get(one.stoppedBy)),
      stopReason: one.stopReason,
    })),
    steps: details.steps.map((step) => {
      const done = doneOf(step, details.work);
      return {
        id: step.id,
        status: stepStatusOf(step, done),
        position: step.position,
        phase: step.phase,
        serviceId: step.serviceId,
        nameAr: step.nameAr,
        nameEn: step.nameEn,
        quantity: step.quantity,
        done,
        // Left out, not 0: 0 would say that nothing was invoiced.
        ...(money && { invoiced: money.counts.get(step.id) ?? 0 }),
        price: step.price,
        gapDays: step.gapDays,
        teeth: step.teeth,
        surfaces: step.surfaces,
        note: step.note,
        acceptedAt: step.acceptedAt,
        acceptedBy: toStaffName(staff.get(step.acceptedBy)),
        cancelledAt: step.cancelledAt,
        cancelledBy: toStaffName(staff.get(step.cancelledBy)),
        cancelReason: step.cancelReason,
        work: details.work
          .filter(({ stepId }) => stepId === step.id)
          .map(({ visitId, quantity, note, createdAt }) => ({
            visitId,
            quantity,
            note,
            createdAt,
          })),
      };
    }),
    agreed: agreedOf(details),
    ...(money && { invoices: money.invoices }),
    updatedAt: plan.updatedAt,
  };
};
