import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { ImagePurpose } from './images.js';

/** The record of an uploaded file. The file itself is in the storage. */
@Entity('files')
export class StoredFile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Null only for images of the whole system, such as a specialization's icon. */
  @Column({ type: 'uuid', name: 'clinic_id', nullable: true })
  clinicId: string | null;

  @Column({ type: 'text' })
  purpose: ImagePurpose;

  @Column({ type: 'text', name: 'storage_key' })
  storageKey: string;

  /** The copy for lists. Null when the image is small already. */
  @Column({ type: 'text', name: 'small_storage_key', nullable: true })
  smallStorageKey: string | null;

  @Column({ type: 'text', name: 'mime_type' })
  mimeType: string;

  /** Of every copy together. */
  @Column({ type: 'integer', name: 'size_bytes' })
  sizeBytes: number;

  @Column({ type: 'integer' })
  width: number;

  @Column({ type: 'integer' })
  height: number;

  @Column({ type: 'uuid', name: 'uploaded_by' })
  uploadedBy: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
