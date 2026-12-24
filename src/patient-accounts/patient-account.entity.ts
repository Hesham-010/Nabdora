import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Lang } from '../i18n/messages.js';

/** A website sign-in. The medical file is another table, one per clinic. */
@Entity('patient_accounts')
export class PatientAccount {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'text' })
  email: string;

  @Column({ type: 'timestamptz', name: 'email_verified_at', nullable: true })
  emailVerifiedAt: Date | null;

  @Column({ type: 'text', name: 'password_hash' })
  passwordHash: string;

  /** Of the messages sent to the patient. */
  @Column({ type: 'text', default: 'ar' })
  lang: Lang;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
