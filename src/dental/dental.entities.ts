import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { EffectKind, RecordKind, Surface } from './chart.js';

/** What a service does to the tooth when it is done from a treatment plan. */
@Entity('dental_service_effects')
export class ServiceEffect {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The main clinic. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'service_id' })
  serviceId: string;

  @Column({ type: 'text' })
  effect: EffectKind;
}

/** `replaced` is by the server, when something newer took its place. */
export type CloseReason = 'replaced' | 'resolved' | 'mistake';

/** Something that is true of a tooth until a visit closes it. Final once its visit is closed. */
@Entity('dental_records')
export class DentalRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The main clinic. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'patient_id' })
  patientId: string;

  @Column({ type: 'uuid', name: 'visit_id' })
  visitId: string;

  @Column({ type: 'smallint' })
  position: number;

  @Column({ type: 'text' })
  kind: RecordKind;

  /** FDI numbers. More than one for a bridge only. */
  @Column({ type: 'smallint', array: true })
  teeth: number[];

  /** The false teeth of a bridge. */
  @Column({ type: 'smallint', array: true })
  pontics: number[];

  @Column({ type: 'text', array: true })
  surfaces: Surface[];

  /** 1 to 3, of a loose tooth. */
  @Column({ type: 'smallint', nullable: true })
  grade: number | null;

  /** Done in this clinic, or before it. Null for what nobody does, such as decay. */
  @Column({ type: 'boolean', name: 'is_here', nullable: true })
  isHere: boolean | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Of the treatment plan that wrote it. Null when the doctor did. */
  @Column({ type: 'uuid', name: 'step_id', nullable: true })
  stepId: string | null;

  @Column({ type: 'uuid', name: 'closed_visit_id', nullable: true })
  closedVisitId: string | null;

  @Column({ type: 'text', name: 'close_reason', nullable: true })
  closeReason: CloseReason | null;

  @Column({ type: 'text', name: 'close_note', nullable: true })
  closeNote: string | null;
}
