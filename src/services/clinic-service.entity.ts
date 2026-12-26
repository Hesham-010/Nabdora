import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/** `after_exam` has no price: the doctor sets it after seeing the patient. */
export const priceTypes = ['fixed', 'from', 'after_exam'] as const;
export type PriceType = (typeof priceTypes)[number];

/** Something a clinic offers, such as a filling. */
@Entity('services')
export class ClinicService {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Always a main clinic: its branches have the same services and prices. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'clinic_specialization_id' })
  clinicSpecializationId: string;

  @Column({ type: 'text', name: 'name_ar' })
  nameAr: string;

  @Column({ type: 'text', name: 'name_en', nullable: true })
  nameEn: string | null;

  @Column({ type: 'text', name: 'description_ar', nullable: true })
  descriptionAr: string | null;

  @Column({ type: 'text', name: 'description_en', nullable: true })
  descriptionEn: string | null;

  @Column({ type: 'text', name: 'price_type' })
  priceType: PriceType;

  /** In piasters. 0 is free, null only with `after_exam`. */
  @Column({ type: 'integer', nullable: true })
  price: number | null;

  /** Whether the website shows the price. */
  @Column({ type: 'boolean', name: 'show_price', default: false })
  showPrice: boolean;

  @Column({ type: 'smallint', name: 'duration_minutes', nullable: true })
  durationMinutes: number | null;

  /** Whether the website shows the service. */
  @Column({ type: 'boolean', name: 'is_visible', default: true })
  isVisible: boolean;

  @Column({ type: 'uuid', name: 'image_file_id', nullable: true })
  imageFileId: string | null;

  @Column({ type: 'timestamptz', name: 'disabled_at', nullable: true })
  disabledAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
