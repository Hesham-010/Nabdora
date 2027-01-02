import {
  Column,
  CreateDateColumn,
  DeleteDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export const genders = ['male', 'female'] as const;
export const bloodTypes = [
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
] as const;
export const smokingStates = ['never', 'former', 'current'] as const;
export const medicalSections = [
  'allergy',
  'chronic',
  'medication',
  'surgery',
  'family',
] as const;
export type MedicalSection = (typeof medicalSections)[number];

/** What a clinic uploads. A signed consent is kept beside them, but never listed with them. */
export const fileKinds = [
  'xray',
  'lab',
  'prescription',
  'photo',
  'other',
] as const;
export type FileKind = (typeof fileKinds)[number] | 'consent';

export const signers = ['patient', 'guardian'] as const;

export const activityActions = [
  'opened',
  'created',
  'updated',
  'archived',
  'restored',
  'lookedUp',
  'transferred',
  'merged',
  'doctorAdded',
  'doctorEnded',
  'doctorRemoved',
  'historyOpened',
  'historyUpdated',
  'itemAdded',
  'itemEnded',
  'itemVoided',
  'filesListed',
  'filePreviewed',
  'fileOpened',
  'fileAdded',
  'fileUpdated',
  'fileDeleted',
  'consentAdded',
  'consentOpened',
  'consentWithdrawn',
  'accountDetached',
  'appointmentBooked',
  'appointmentChanged',
  'appointmentCancelled',
  'appointmentMissed',
  'appointmentReopened',
  'patientArrived',
  'patientLeft',
  'visitsListed',
  'visitOpened',
  'visitStarted',
  'visitUpdated',
  'visitCompleted',
  'visitAddendumAdded',
  'invoicesListed',
  'invoiceIssued',
  'invoiceVoided',
  'paymentAdded',
  'discountAdded',
  'refundAdded',
  'entryCancelled',
  'plansListed',
  'planOpened',
  'planCreated',
  'planUpdated',
  'planAccepted',
  'planRejected',
  'planStopped',
  'planResumed',
  'planDoctorChanged',
  'planRemindersChanged',
  'chartOpened',
] as const;
export type ActivityAction = (typeof activityActions)[number];

@Entity('patients')
export class Patient {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The place the patient goes to now: the main clinic or a branch. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'main_clinic_id' })
  mainClinicId: string;

  /** Where the file was opened. A transfer does not change it. */
  @Column({ type: 'uuid', name: 'first_clinic_id' })
  firstClinicId: string;

  @Column({ type: 'integer', name: 'file_number' })
  fileNumber: number;

  @Column({ type: 'text', name: 'old_file_number', nullable: true })
  oldFileNumber: string | null;

  @Column({ type: 'text' })
  name: string;

  /** Null only when the guardian has one. */
  @Column({ type: 'text', nullable: true })
  phone: string | null;

  @Column({ type: 'text', name: 'second_phone', nullable: true })
  secondPhone: string | null;

  @Column({ type: 'text' })
  gender: (typeof genders)[number];

  @Column({ type: 'date', name: 'birth_date' })
  birthDate: string;

  @Column({ type: 'boolean', name: 'is_birth_date_estimated', default: false })
  isBirthDateEstimated: boolean;

  @Column({ type: 'text', nullable: true })
  address: string | null;

  /** Never for the patient. */
  @Column({ type: 'text', name: 'admin_notes', nullable: true })
  adminNotes: string | null;

  @Column({ type: 'text', name: 'guardian_name', nullable: true })
  guardianName: string | null;

  @Column({ type: 'text', name: 'guardian_relation', nullable: true })
  guardianRelation: string | null;

  @Column({ type: 'text', name: 'guardian_phone', nullable: true })
  guardianPhone: string | null;

  @Column({ type: 'timestamptz', name: 'archived_at', nullable: true })
  archivedAt: Date | null;

  /** The file that took everything of this one. */
  @Column({ type: 'uuid', name: 'merged_into_id', nullable: true })
  mergedIntoId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

/** `clinicId` is the main clinic here and in every table below. */
@Entity('patient_doctors')
export class PatientDoctor {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'started_at' })
  startedAt: Date;

  /** From then on the doctor only reads the file. */
  @Column({ type: 'timestamptz', name: 'ended_at', nullable: true })
  endedAt: Date | null;

  /** The bookings this period rests on: without one left it is deleted. Null when the doctor follows whatever happens to them. */
  @Column({ type: 'integer', name: 'open_bookings', nullable: true })
  openBookings: number | null;
}

@Entity('patient_account_links')
export class PatientAccountLink {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @Column({ type: 'uuid', name: 'account_id' })
  accountId: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

@Entity('patient_medical_profiles')
export class MedicalProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @Column({ type: 'text', name: 'blood_type', nullable: true })
  bloodType: (typeof bloodTypes)[number] | null;

  @Column({ type: 'text', nullable: true })
  smoking: (typeof smokingStates)[number] | null;

  @Column({ type: 'boolean', name: 'is_pregnant', nullable: true })
  isPregnant: boolean | null;

  @Column({ type: 'date', name: 'pregnancy_confirmed_on', nullable: true })
  pregnancyConfirmedOn: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /** Asked, and the answer was "none". */
  @Column({ type: 'text', array: true, name: 'none_sections', default: '{}' })
  noneSections: MedicalSection[];

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

/** Never edited or deleted: it ends, or it is marked as a mistake. */
@Entity('patient_medical_items')
export class MedicalItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @Column({ type: 'text' })
  section: MedicalSection;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'smallint', nullable: true })
  year: number | null;

  @Column({ type: 'boolean', name: 'is_important', default: false })
  isImportant: boolean;

  @Column({ type: 'uuid', name: 'created_by' })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'ended_at', nullable: true })
  endedAt: Date | null;

  @Column({ type: 'uuid', name: 'ended_by', nullable: true })
  endedBy: string | null;

  @Column({ type: 'timestamptz', name: 'voided_at', nullable: true })
  voidedAt: Date | null;

  @Column({ type: 'uuid', name: 'voided_by', nullable: true })
  voidedBy: string | null;
}

/** Neither ended nor a mistake. */
export const isActive = ({
  endedAt,
  voidedAt,
}: Pick<MedicalItem, 'endedAt' | 'voidedAt'>): boolean => !endedAt && !voidedAt;

/** The record of a file. The file itself is in the storage, encrypted. */
@Entity('patient_files')
export class PatientFile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @Column({ type: 'text' })
  kind: FileKind;

  @Column({ type: 'text' })
  title: string;

  @Column({ type: 'date', name: 'taken_on', nullable: true })
  takenOn: string | null;

  /** From the patient, on the website. */
  @Column({ type: 'boolean', name: 'is_hidden', default: false })
  isHidden: boolean;

  @Column({ type: 'text', name: 'mime_type' })
  mimeType: string;

  /** In the storage, with the preview. */
  @Column({ type: 'integer', name: 'size_bytes' })
  sizeBytes: number;

  @Column({ type: 'text', name: 'storage_key' })
  storageKey: string;

  /** Images only. */
  @Column({ type: 'text', name: 'preview_storage_key', nullable: true })
  previewStorageKey: string | null;

  /** The visit it was uploaded in. */
  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  @Column({ type: 'uuid', name: 'uploaded_by' })
  uploadedBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  /** Hidden from everyone, but kept in the storage. */
  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at' })
  deletedAt: Date | null;
}

/** One for the whole system, so it has no clinic. Never edited: a change is a new version. */
@Entity('consent_texts')
export class ConsentText {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'integer' })
  version: number;

  /** `{clinic}` in it is the clinic's name. */
  @Column({ type: 'text', name: 'body_ar' })
  bodyAr: string;

  @Column({ type: 'text', name: 'body_en' })
  bodyEn: string;

  @Column({ type: 'uuid', name: 'created_by' })
  createdBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

@Entity('patient_consents')
export class PatientConsent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @Column({ type: 'uuid', name: 'consent_text_id' })
  consentTextId: string;

  /** The photo of the signed paper. */
  @Column({ type: 'uuid', name: 'file_id' })
  fileId: string;

  @Column({ type: 'text', name: 'signed_by' })
  signedBy: (typeof signers)[number];

  @Column({ type: 'text', name: 'signer_name' })
  signerName: string;

  @Column({ type: 'date', name: 'signed_on' })
  signedOn: string;

  @Column({ type: 'uuid', name: 'recorded_by' })
  recordedBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'withdrawn_at', nullable: true })
  withdrawnAt: Date | null;

  @Column({ type: 'uuid', name: 'withdrawn_by', nullable: true })
  withdrawnBy: string | null;
}

/** Names of fields only, never their values. The database refuses to change or delete a row. */
@Entity('patient_activity')
export class PatientActivity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  /** Null when the patient did it, on the website. */
  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId: string | null;

  @Column({ type: 'uuid', name: 'account_id', nullable: true })
  accountId: string | null;

  @Column({ type: 'text' })
  action: ActivityAction;

  @Column({ type: 'text', array: true, default: '{}' })
  fields: string[];

  /** The doctor, item, file, consent, account or other patient it is about. */
  @Column({ type: 'uuid', name: 'target_id', nullable: true })
  targetId: string | null;

  @Column({ type: 'uuid', name: 'from_clinic_id', nullable: true })
  fromClinicId: string | null;

  @Column({ type: 'uuid', name: 'to_clinic_id', nullable: true })
  toClinicId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
