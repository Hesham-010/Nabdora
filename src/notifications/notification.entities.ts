import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { ChannelName, NotificationType } from './notification-types.js';

export const deliveryStatuses = [
  'queued',
  'sending',
  'retrying',
  'sent',
  'failed',
  'expired',
  'cancelled',
] as const;
export type DeliveryStatus = (typeof deliveryStatuses)[number];

@Entity('notification_settings')
export class NotificationSetting {
  /** `*` is the whole channel. */
  @PrimaryColumn({ type: 'text' })
  type: NotificationType | '*';

  @PrimaryColumn({ type: 'text' })
  channel: ChannelName;

  @Column({ type: 'boolean' })
  enabled: boolean;

  @Column({ type: 'timestamptz', name: 'updated_at', default: () => 'now()' })
  updatedAt: Date;
}

@Entity('notification_deliveries')
export class NotificationDelivery {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id', nullable: true })
  clinicId: string | null;

  @Column({ type: 'text', name: 'account_id', nullable: true })
  accountId: string | null;

  @Column({ type: 'text' })
  type: NotificationType;

  @Column({ type: 'text' })
  channel: ChannelName;

  @Column({ type: 'text', default: 'queued' })
  status: DeliveryStatus;

  @Column({ type: 'integer', default: 0 })
  attempts: number;

  @Column({ type: 'text', name: 'error_code', nullable: true })
  errorCode: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'timestamptz', name: 'sent_at', nullable: true })
  sentAt: Date | null;
}

@Entity('push_devices')
export class PushDevice {
  @PrimaryColumn({ type: 'text', name: 'session_id' })
  sessionId: string;

  @Column({ type: 'text', name: 'account_id' })
  accountId: string;

  @Column({ type: 'text' })
  token: string;
}
