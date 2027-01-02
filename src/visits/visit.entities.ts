import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const visitTypes = ['exam', 'followUp'] as const;
export type VisitType = (typeof visitTypes)[number];

/** `left` without seeing the doctor, `voided` when "arrived" was pressed by mistake. */
export const visitStatuses = [
  'waiting',
  'inProgress',
  'done',
  'left',
  'voided',
] as const;
export type VisitStatus = (typeof visitStatuses)[number];

/** A patient who came. Once it is closed, the database refuses to change what the doctor wrote. */
@Entity('visits')
export class Visit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The place: the main clinic or a branch. A transfer of the patient does not change it. */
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

  /** Null when the patient came without one. */
  @Column({ type: 'uuid', name: 'appointment_id', nullable: true })
  appointmentId: string | null;

  /** The time of the appointment, for the order of the queue. */
  @Column({ type: 'timestamptz', name: 'booked_at', nullable: true })
  bookedAt: Date | null;

  /** Of the doctor's work: after midnight it may be the day before. */
  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'text' })
  type: VisitType;

  /** The visit this one follows. A follow-up of an exam on paper has none. */
  @Column({ type: 'uuid', name: 'follow_up_of_id', nullable: true })
  followUpOfId: string | null;

  @Column({ type: 'text', default: 'waiting' })
  status: VisitStatus;

  @CreateDateColumn({ type: 'timestamptz', name: 'arrived_at' })
  arrivedAt: Date;

  @Column({ type: 'uuid', name: 'arrived_by' })
  arrivedBy: string;

  @Column({ type: 'timestamptz', name: 'started_at', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', name: 'ended_at', nullable: true })
  endedAt: Date | null;

  /** What the patient said when booking. */
  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'text', nullable: true })
  complaint: string | null;

  /** Blood pressure, with `diastolic`. */
  @Column({ type: 'smallint', nullable: true })
  systolic: number | null;

  @Column({ type: 'smallint', nullable: true })
  diastolic: number | null;

  @Column({ type: 'smallint', nullable: true })
  pulse: number | null;

  @Column({ type: 'real', nullable: true })
  temperature: number | null;

  @Column({ type: 'real', name: 'weight_kg', nullable: true })
  weightKg: number | null;

  @Column({ type: 'real', name: 'height_cm', nullable: true })
  heightCm: number | null;

  @Column({ type: 'text', nullable: true })
  examination: string | null;

  @Column({ type: 'text', nullable: true })
  diagnosis: string | null;

  /** From the patient, until the doctor tells them. */
  @Column({ type: 'boolean', name: 'is_diagnosis_hidden', default: false })
  isDiagnosisHidden: boolean;

  /** For the patient, on the website too. */
  @Column({ type: 'text', nullable: true })
  instructions: string | null;

  /** Never for the patient. */
  @Column({ type: 'text', name: 'internal_notes', nullable: true })
  internalNotes: string | null;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

/** One line of the prescription. `clinicId` is the main clinic here and below. */
@Entity('visit_medications')
export class VisitMedication {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'visit_id' })
  visitId: string;

  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  dosage: string | null;

  @Column({ type: 'text', nullable: true })
  duration: string | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;
}

/** Something done in the visit, with a copy of its names and price. */
@Entity('visit_services')
export class VisitService {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'visit_id' })
  visitId: string;

  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'uuid', name: 'service_id' })
  serviceId: string;

  @Column({ type: 'text', name: 'name_ar' })
  nameAr: string;

  @Column({ type: 'text', name: 'name_en', nullable: true })
  nameEn: string | null;

  @Column({ type: 'smallint' })
  quantity: number;

  /** Of one, in piasters. Null until the invoice sets it. */
  @Column({ type: 'integer', nullable: true })
  price: number | null;

  /** Of a treatment plan, which wrote this line. Null when the doctor did. */
  @Column({ type: 'uuid', name: 'step_id', nullable: true })
  stepId: string | null;
}

/** What the doctor adds after the visit is closed. Never edited or deleted. */
@Entity('visit_addenda')
export class VisitAddendum {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'visit_id' })
  visitId: string;

  @Column({ type: 'text' })
  body: string;

  @Column({ type: 'uuid', name: 'created_by' })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
