import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { VisitType } from '../visits/visit.entities.js';

export const appointmentStatuses = [
  'booked',
  'arrived',
  'cancelled',
  'noShow',
] as const;
export type AppointmentStatus = (typeof appointmentStatuses)[number];

/** A time booked for a patient with a doctor. Nothing is deleted: it is cancelled. */
@Entity('appointments')
export class Appointment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The place: the main clinic or a branch. A transfer of the patient does not change it. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'main_clinic_id' })
  mainClinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  /** Where the patient's file was when it was booked. */
  @Column({ type: 'uuid', name: 'patient_clinic_id' })
  patientClinicId: string;

  @Column({ type: 'uuid', name: 'clinic_specialization_id' })
  clinicSpecializationId: string;

  @Column({ type: 'uuid', name: 'doctor_id' })
  doctorId: string;

  @Column({ type: 'uuid', name: 'service_id', nullable: true })
  serviceId: string | null;

  @Column({ type: 'text' })
  type: VisitType;

  /** The visit whose doctor chose this time. A follow-up of an exam on paper has none. */
  @Column({ type: 'uuid', name: 'follow_up_of_visit_id', nullable: true })
  followUpOfVisitId: string | null;

  @Column({ type: 'timestamptz', name: 'starts_at' })
  startsAt: Date;

  @Column({ type: 'timestamptz', name: 'ends_at' })
  endsAt: Date;

  /** Of the doctor's shift: 00:30 may belong to the day before. */
  @Column({ type: 'date', name: 'work_day' })
  workDay: string;

  /** Outside the doctor's times, and the staff confirmed it. */
  @Column({ type: 'boolean', name: 'is_outside_hours', default: false })
  isOutsideHours: boolean;

  @Column({ type: 'text', default: 'booked' })
  status: AppointmentStatus;

  /** Why the patient comes. It is medical, so it needs `visits.view`. */
  @Column({ type: 'text', nullable: true })
  reason: string | null;

  /** Null when the patient booked it, on the website. */
  @Column({ type: 'uuid', name: 'booked_by', nullable: true })
  bookedBy: string | null;

  @Column({ type: 'uuid', name: 'booked_by_account_id', nullable: true })
  bookedByAccountId: string | null;

  @Column({ type: 'timestamptz', name: 'cancelled_at', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'uuid', name: 'cancelled_by', nullable: true })
  cancelledBy: string | null;

  @Column({ type: 'uuid', name: 'cancelled_by_account_id', nullable: true })
  cancelledByAccountId: string | null;

  /** The patient asked for it, whoever recorded it. */
  @Column({ type: 'boolean', name: 'is_patient_cancel', nullable: true })
  isPatientCancel: boolean | null;

  /** For the staff only: the patient is not told. */
  @Column({ type: 'text', name: 'cancel_reason', nullable: true })
  cancelReason: string | null;

  /** Also set when no reminder is needed. */
  @Column({ type: 'timestamptz', name: 'reminded_at', nullable: true })
  remindedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

/** They limit the patient on the website, never the staff. */
@Entity('clinic_booking_settings')
export class BookingSettings {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Always a main clinic, for its branches too. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  /** Off, the website still shows the clinic, and patients book by phone. */
  @Column({ type: 'boolean', name: 'is_online' })
  isOnline: boolean;

  @Column({ type: 'smallint', name: 'min_notice_hours' })
  minNoticeHours: number;

  @Column({ type: 'smallint', name: 'max_days_ahead' })
  maxDaysAhead: number;

  /** The patient cancels or changes until this many hours before. */
  @Column({ type: 'smallint', name: 'change_until_hours' })
  changeUntilHours: number;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

export type BookingRules = Pick<
  BookingSettings,
  'isOnline' | 'minNoticeHours' | 'maxDaysAhead' | 'changeUntilHours'
>;

/** Until the clinic changes them. */
export const defaultBookingRules: BookingRules = {
  isOnline: true,
  minNoticeHours: 2,
  maxDaysAhead: 30,
  changeUntilHours: 4,
};
