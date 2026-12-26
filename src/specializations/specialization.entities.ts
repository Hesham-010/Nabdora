import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** The screens made for one specialization. None means the general ones. */
export const specialtyModules = ['dental'] as const;
export type SpecialtyModule = (typeof specialtyModules)[number];

/** The super admin's list, for the whole system. */
@Entity('specializations')
export class Specialization {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text', name: 'name_ar' })
  nameAr: string;

  @Column({ type: 'text', name: 'name_en', nullable: true })
  nameEn: string | null;

  @Column({ type: 'text', name: 'description_ar', nullable: true })
  descriptionAr: string | null;

  @Column({ type: 'text', name: 'description_en', nullable: true })
  descriptionEn: string | null;

  /** Its name in the website's links. */
  @Column({ type: 'text' })
  slug: string;

  @Column({ type: 'uuid', name: 'icon_file_id', nullable: true })
  iconFileId: string | null;

  @Column({ type: 'uuid', name: 'image_file_id', nullable: true })
  imageFileId: string | null;

  @Column({ type: 'text', nullable: true })
  color: string | null;

  @Column({ type: 'text', name: 'module_key', nullable: true })
  moduleKey: SpecialtyModule | null;

  /** Clinics that have it keep it; no other clinic can add it. */
  @Column({ type: 'timestamptz', name: 'disabled_at', nullable: true })
  disabledAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

/** A specialization a clinic has. Doctors, services and bookings link to it. */
@Entity('clinic_specializations')
export class ClinicSpecialization {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Always a main clinic: its branches share its specializations. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'specialization_id' })
  specializationId: string;

  @ManyToOne(() => Specialization)
  @JoinColumn({ name: 'specialization_id' })
  specialization: Specialization;

  /** Null shows the text of the specialization. */
  @Column({ type: 'text', name: 'description_ar', nullable: true })
  descriptionAr: string | null;

  @Column({ type: 'text', name: 'description_en', nullable: true })
  descriptionEn: string | null;

  /** Shown on the website. */
  @Column({ type: 'boolean', name: 'is_visible', default: true })
  isVisible: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

/** Any staff account the clinic puts in a specialization is a doctor in it. */
@Entity('clinic_specialization_doctors')
export class SpecializationDoctor {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The main clinic, as in `ClinicSpecialization`. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'clinic_specialization_id' })
  clinicSpecializationId: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;
}

/** A weekly time of one doctor in one specialization and one place. */
@Entity('clinic_specialization_times')
export class SpecializationTime {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The place: the main clinic or a branch. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'clinic_specialization_doctor_id' })
  specializationDoctorId: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  /** 0 is Sunday, as in JavaScript. */
  @Column({ type: 'smallint' })
  weekday: number;

  @Column({ type: 'time', name: 'starts_at' })
  startsAt: string;

  /** Earlier than `startsAt` means the next day. */
  @Column({ type: 'time', name: 'ends_at' })
  endsAt: string;

  @Column({ type: 'smallint', name: 'slot_minutes' })
  slotMinutes: number;
}

/** Days off of a whole place, or of one doctor in it. */
@Entity('clinic_closures')
export class ClinicClosure {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  /** Null closes the whole place. */
  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId: string | null;

  @Column({ type: 'date', name: 'from_date' })
  fromDate: string;

  @Column({ type: 'date', name: 'to_date' })
  toDate: string;

  /** For the staff only, never on the website. */
  @Column({ type: 'text', nullable: true })
  reason: string | null;
}
