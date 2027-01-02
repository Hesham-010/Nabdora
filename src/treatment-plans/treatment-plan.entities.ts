import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** Worked out by `treatment_plan_status()` in `013_treatment_plans.sql`, never stored. */
export const planStatuses = [
  'draft',
  'offered',
  'active',
  'finished',
  'rejected',
  'stopped',
] as const;
export type PlanStatus = (typeof planStatuses)[number];

export const foods = ['before', 'with', 'after'] as const;
export type Food = (typeof foods)[number];

export const routes = [
  'oral',
  'topical',
  'drops',
  'injection',
  'inhaler',
  'suppository',
] as const;
export type Route = (typeof routes)[number];

/** How a patient is treated, in any specialization: medicines at home, steps in the clinic, or both. */
@Entity('treatment_plans')
export class TreatmentPlan {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The patient's place when it was made. A transfer does not change it. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'main_clinic_id' })
  mainClinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @Column({ type: 'uuid', name: 'clinic_specialization_id' })
  clinicSpecializationId: string;

  /** The only one who writes in it. */
  @Column({ type: 'uuid', name: 'doctor_id' })
  doctorId: string;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'text', nullable: true })
  goal: string | null;

  /** For the patient, such as food to avoid. */
  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  /** Never for the patient. */
  @Column({ type: 'text', name: 'internal_notes', nullable: true })
  internalNotes: string | null;

  /** Goes up with every change, so that a patient accepts what they saw. */
  @Column({ type: 'integer' })
  version: number;

  /** Null is a draft, which the patient does not see. */
  @Column({ type: 'timestamptz', name: 'presented_at', nullable: true })
  presentedAt: Date | null;

  @Column({ type: 'timestamptz', name: 'rejected_at', nullable: true })
  rejectedAt: Date | null;

  @Column({ type: 'timestamptz', name: 'stopped_at', nullable: true })
  stoppedAt: Date | null;

  /** By the doctor. A plan with nothing left finishes by itself, without this. */
  @Column({ type: 'timestamptz', name: 'finished_at', nullable: true })
  finishedAt: Date | null;

  @Column({ type: 'uuid', name: 'closed_by', nullable: true })
  closedBy: string | null;

  @Column({ type: 'text', name: 'close_reason', nullable: true })
  closeReason: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

/** A medicine at home. Once the patient was told to take it, it is stopped and never changed. */
@Entity('treatment_plan_medications')
export class PlanMedication {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The main clinic. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'plan_id' })
  planId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  dosage: string | null;

  /** On Egypt's clock, such as 09:00:00. */
  @Column({ type: 'time', array: true })
  times: string[];

  /** 0 is Sunday. Null is every day. */
  @Column({ type: 'smallint', array: true, nullable: true })
  weekdays: number[] | null;

  @Column({ type: 'boolean', name: 'as_needed' })
  asNeeded: boolean;

  @Column({ type: 'text', nullable: true })
  food: Food | null;

  @Column({ type: 'text', nullable: true })
  route: Route | null;

  /** How to take it, in the doctor's words. */
  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  @Column({ type: 'date', name: 'starts_on' })
  startsOn: string;

  /** The last day. Null goes on until the doctor stops it. */
  @Column({ type: 'date', name: 'ends_on', nullable: true })
  endsOn: string | null;

  /** Of the next reminder. */
  @Column({ type: 'timestamptz', name: 'next_dose_at', nullable: true })
  nextDoseAt: Date | null;

  @Column({ type: 'uuid', name: 'created_by' })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'stopped_at', nullable: true })
  stoppedAt: Date | null;

  @Column({ type: 'uuid', name: 'stopped_by', nullable: true })
  stoppedBy: string | null;

  @Column({ type: 'text', name: 'stop_reason', nullable: true })
  stopReason: string | null;
}

/** A service of the clinic, once or many times. The database refuses to change what the patient accepted. */
@Entity('treatment_plan_steps')
export class PlanStep {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The main clinic. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'plan_id' })
  planId: string;

  @Column({ type: 'smallint' })
  position: number;

  /** 1 is the first, such as what is urgent. */
  @Column({ type: 'smallint', nullable: true })
  phase: number | null;

  @Column({ type: 'uuid', name: 'service_id' })
  serviceId: string;

  @Column({ type: 'text', name: 'name_ar' })
  nameAr: string;

  @Column({ type: 'text', name: 'name_en', nullable: true })
  nameEn: string | null;

  /** How many times, such as 12 sessions. */
  @Column({ type: 'smallint' })
  quantity: number;

  /** Of one, in piasters. Null until the invoice sets it. */
  @Column({ type: 'integer', nullable: true })
  price: number | null;

  /** The days to wait before each. */
  @Column({ type: 'smallint', name: 'gap_days', nullable: true })
  gapDays: number | null;

  /** For a dental clinic only, as is `surfaces`: the dental module checks them. */
  @Column({ type: 'smallint', array: true, default: [] })
  teeth: number[];

  @Column({ type: 'text', array: true, default: [] })
  surfaces: string[];

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'accepted_at', nullable: true })
  acceptedAt: Date | null;

  /** Whoever recorded that the patient accepted. */
  @Column({ type: 'uuid', name: 'accepted_by', nullable: true })
  acceptedBy: string | null;

  /** What was not done yet. What was done stays. */
  @Column({ type: 'timestamptz', name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', name: 'cancelled_by', nullable: true })
  cancelledBy: string | null;

  @Column({ type: 'text', name: 'cancel_reason', nullable: true })
  cancelReason: string | null;
}

/** What one visit did of a step. Final once the visit is closed. */
@Entity('treatment_plan_work')
export class PlanWork {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The main clinic. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'step_id' })
  stepId: string;

  @Column({ type: 'uuid', name: 'visit_id' })
  visitId: string;

  /** 0 is work that did not finish one, such as an adjustment of braces. */
  @Column({ type: 'smallint' })
  quantity: number;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

/** A website account that asked to be reminded of the medicines of a plan. */
@Entity('treatment_plan_reminders')
export class PlanReminder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The main clinic. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'plan_id' })
  planId: string;

  @Column({ type: 'uuid', name: 'account_id' })
  accountId: string;
}
