import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('clinics')
export class Clinic {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The main clinic of a branch. Null for a main clinic. */
  @Column({ type: 'uuid', name: 'parent_id', nullable: true })
  parentId: string | null;

  @Column({ type: 'text', name: 'name_ar' })
  nameAr: string;

  @Column({ type: 'text', name: 'name_en', nullable: true })
  nameEn: string | null;

  /** Main clinics only: branches use the logo of their main clinic. */
  @Column({ type: 'uuid', name: 'logo_file_id', nullable: true })
  logoFileId: string | null;

  /** Its name in the website's links. Main clinics only; without one there is no page. */
  @Column({ type: 'text', nullable: true })
  slug: string | null;

  /** Main clinics only. */
  @Column({ type: 'text', name: 'about_ar', nullable: true })
  aboutAr: string | null;

  @Column({ type: 'text', name: 'about_en', nullable: true })
  aboutEn: string | null;

  /** For the public: a landline or a short number too. */
  @Column({ type: 'text', nullable: true })
  phone: string | null;

  @Column({ type: 'text', nullable: true })
  whatsapp: string | null;

  @Column({ type: 'text', nullable: true })
  email: string | null;

  @Column({ type: 'text', name: 'address_ar', nullable: true })
  addressAr: string | null;

  @Column({ type: 'text', name: 'address_en', nullable: true })
  addressEn: string | null;

  @Column({ type: 'text', name: 'map_url', nullable: true })
  mapUrl: string | null;

  @Column({ type: 'text', name: 'facebook_url', nullable: true })
  facebookUrl: string | null;

  @Column({ type: 'text', name: 'instagram_url', nullable: true })
  instagramUrl: string | null;

  @Column({ type: 'text', name: 'tiktok_url', nullable: true })
  tiktokUrl: string | null;

  /** The clinic's own switch for its page on the website. */
  @Column({ type: 'boolean', name: 'is_published', default: true })
  isPublished: boolean;

  /** By the super admin. The website does not show a main clinic before it. */
  @Column({ type: 'timestamptz', name: 'approved_at', nullable: true })
  approvedAt: Date | null;

  /** Null until the owner who registered it confirms the email. */
  @Column({
    type: 'timestamptz',
    name: 'confirmed_at',
    nullable: true,
    default: () => 'now()',
  })
  confirmedAt: Date | null;

  @Column({ type: 'boolean', name: 'self_registered', default: false })
  selfRegistered: boolean;

  @Column({ type: 'timestamptz', name: 'disabled_at', nullable: true })
  disabledAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

/** A photo of a place: the main clinic or a branch. */
@Entity('clinic_images')
export class ClinicImage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'file_id' })
  fileId: string;

  /** The first is the cover. */
  @Column({ type: 'integer' })
  position: number;
}

export const clinicStatuses = [
  'unconfirmed',
  'pending',
  'active',
  'disabled',
] as const;
export type ClinicStatus = (typeof clinicStatuses)[number];

/** `pending` waits for the super admin's approval. */
export const statusOf = (
  clinic: Pick<Clinic, 'disabledAt' | 'confirmedAt' | 'approvedAt'>,
): ClinicStatus => {
  if (clinic.disabledAt) return 'disabled';
  if (!clinic.confirmedAt) return 'unconfirmed';
  return clinic.approvedAt ? 'active' : 'pending';
};
