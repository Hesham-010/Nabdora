import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import type { ListQueryDto } from '../database/list-query.dto.js';
import {
  type DeliveryStatus,
  NotificationDelivery,
  NotificationSetting,
} from './notification.entities.js';

export type DeliveryFilters = Partial<
  Pick<NotificationDelivery, 'type' | 'channel' | 'status'> & {
    clinicId: string;
  }
>;

/** For the super admin and the server itself, over all clinics, so this does not extend `BaseRepository`. */
@Injectable()
export class NotificationsRepository {
  constructor(
    @InjectRepository(NotificationSetting)
    private readonly settings: Repository<NotificationSetting>,
    @InjectRepository(NotificationDelivery)
    private readonly deliveries: Repository<NotificationDelivery>,
  ) {}

  findSettings(): Promise<NotificationSetting[]> {
    return this.settings.find();
  }

  async saveSetting(
    setting: Pick<NotificationSetting, 'type' | 'channel' | 'enabled'>,
  ): Promise<void> {
    await this.settings.upsert({ ...setting, updatedAt: new Date() }, [
      'type',
      'channel',
    ]);
  }

  async insertDelivery(
    data: Pick<
      NotificationDelivery,
      'clinicId' | 'accountId' | 'type' | 'channel'
    >,
  ): Promise<string> {
    const delivery = this.deliveries.create(data);
    await this.deliveries.insert(delivery);
    return delivery.id;
  }

  /** Takes the delivery in one statement, so two copies of a message are not both sent. */
  async claim(id: string, from: DeliveryStatus[]): Promise<boolean> {
    const { affected } = await this.deliveries.update(
      { id, status: In(from) },
      { status: 'sending', attempts: () => 'attempts + 1' },
    );
    return affected === 1;
  }

  async setStatus(
    id: string,
    status: DeliveryStatus,
    errorCode: string | null = null,
  ): Promise<void> {
    await this.deliveries.update(
      { id },
      { status, errorCode, ...(status === 'sent' && { sentAt: new Date() }) },
    );
  }

  /** Newest first. */
  listDeliveries(
    filters: DeliveryFilters,
    { page, limit }: ListQueryDto,
  ): Promise<[NotificationDelivery[], number]> {
    return this.deliveries.findAndCount({
      // TypeORM refuses an undefined value.
      where: Object.fromEntries(
        Object.entries(filters).filter(([, value]) => value !== undefined),
      ),
      order: { createdAt: 'DESC', id: 'ASC' },
      take: limit,
      skip: (page - 1) * limit,
    });
  }
}
