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

  @Column({ type: 'timestamptz', name: 'disabled_at', nullable: true })
  disabledAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
