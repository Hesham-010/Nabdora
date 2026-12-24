import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('roles')
export class Role {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Always a main clinic: its branches share its roles. */
  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'text' })
  name: string;

  @Column({ type: 'boolean', name: 'is_owner', default: false })
  isOwner: boolean;

  /** Read it through `permissionsOf()`, never directly. */
  @Column({ type: 'text', array: true })
  permissions: string[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
