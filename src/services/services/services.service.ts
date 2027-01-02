import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { onConstraint } from '../../errors/on-constraint.js';
import {
  FilesService,
  type ImageResponse,
  type LinkImage,
} from '../../files/services/files.service.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import type { ClinicService } from '../clinic-service.entity.js';
import { changePrice } from '../price.js';
import { ServicesRepository } from '../services.repository.js';

export const serviceList: ListConfig = {
  alias: 'service',
  filters: {
    clinicId: { column: 'service.clinicId', op: 'eq' },
    clinicSpecializationId: {
      column: 'service.clinicSpecializationId',
      op: 'eq',
    },
    disabled: { column: 'service.disabledAt', op: 'isSet' },
  },
  search: ['service.nameAr', 'service.nameEn'],
  sort: {
    name: 'service.nameAr',
    price: 'service.price',
    createdAt: 'service.createdAt',
  },
  defaultSort: 'name',
};

/** The website has no filter for disabled services, and no way to sort by a hidden price. */
export const websiteServiceList: ListConfig = {
  ...serviceList,
  filters: {
    clinicSpecializationId: serviceList.filters.clinicSpecializationId,
  },
  sort: { name: 'service.nameAr' },
};

type ServiceData = Pick<ClinicService, 'nameAr' | 'priceType'> &
  Partial<
    Pick<
      ClinicService,
      | 'nameEn'
      | 'descriptionAr'
      | 'descriptionEn'
      | 'price'
      | 'showPrice'
      | 'durationMinutes'
      | 'isVisible'
    >
  >;

export interface ServiceDetails {
  service: ClinicService;
  image: ImageResponse | null;
}

const taken = onConstraint({ services_name_ar_key: 'SERVICE_NAME_TAKEN' });

/** What each clinic offers in its specializations, and the prices. */
@Injectable()
export class ServicesService {
  constructor(
    private readonly services: ServicesRepository,
    private readonly specializations: ClinicSpecializationsService,
    private readonly clinics: ClinicsService,
    private readonly files: FilesService,
  ) {}

  /** A branch account sees the services of its main clinic. */
  async list(
    user: AuthUser,
    query: ListQueryDto,
  ): Promise<[ServiceDetails[], number]> {
    const [rows, total] = await this.services.list(
      user.roleClinicIds,
      query,
      serviceList,
    );
    return [await this.withImages(rows), total];
  }

  async get(user: AuthUser, id: string): Promise<ServiceDetails> {
    const [details] = await this.withImages([await this.find(user, id)]);
    return details;
  }

  async create(
    user: AuthUser,
    {
      clinicSpecializationId,
      ...data
    }: ServiceData & { clinicSpecializationId: string },
  ): Promise<ServiceDetails> {
    const { clinicId } = await this.specializations.findEditable(
      user,
      clinicSpecializationId,
    );
    const { id } = await this.services
      .insert(user.clinicIds, {
        ...data,
        ...changePrice(null, data),
        clinicId,
        clinicSpecializationId,
      })
      .catch(taken);
    return this.get(user, id);
  }

  async update(
    user: AuthUser,
    id: string,
    changes: Partial<ServiceData>,
  ): Promise<ServiceDetails> {
    const service = await this.findEditable(user, id);
    const { priceType, price } = changes;
    await this.services
      .update(user.clinicIds, id, {
        ...changes,
        ...((priceType !== undefined || price !== undefined) &&
          changePrice(service, { priceType, price })),
      })
      .catch(taken);
    return this.get(user, id);
  }

  /** Off the website, and not for new bookings. What was recorded with it stays. */
  async disable(user: AuthUser, id: string): Promise<void> {
    await this.setDisabledAt(user, id, new Date());
  }

  async enable(user: AuthUser, id: string): Promise<void> {
    await this.setDisabledAt(user, id, null);
  }

  async delete(user: AuthUser, id: string): Promise<void> {
    await this.findEditable(user, id);
    await this.files.deleteWithImages(async (manager) => [
      orNotFound(await this.services.deleteWith(manager, user.clinicIds, id)),
    ]);
  }

  async setImage(
    user: AuthUser,
    id: string,
    upload: Buffer | undefined,
  ): Promise<ImageResponse> {
    const { clinicId } = await this.findEditable(user, id);
    return this.files.setImage(
      {
        purpose: 'serviceImage',
        clinicId,
        uploadedBy: user.id,
        link: this.imageOf(user, id),
      },
      upload,
    );
  }

  async removeImage(user: AuthUser, id: string): Promise<void> {
    await this.findEditable(user, id);
    await this.files.removeImage(this.imageOf(user, id));
  }

  /** For the website: `clinicId` is any clinic or branch, from a visitor. */
  async listVisible(
    clinicId: string,
    query: ListQueryDto,
  ): Promise<[ServiceDetails[], number]> {
    const { mainClinicId } = await this.clinics.openPlacesOf(clinicId);
    const [rows, total] = await this.services.listVisible(
      mainClinicId,
      await this.specializations.visibleIdsOf(mainClinicId),
      query,
      websiteServiceList,
    );
    return [await this.withImages(rows), total];
  }

  // For bookings and visits.

  /**
   * The services with these ids, the disabled ones too: for the names in old
   * records. Inside a transaction pass its manager: a second connection from
   * there could wait for ever.
   */
  findAll(
    mainClinicId: string,
    ids: string[],
    manager?: EntityManager,
  ): Promise<ClinicService[]> {
    return this.services.findAll(mainClinicId, ids, manager);
  }

  /** Checks that a patient can have this service of the specialization now. */
  async assertAvailable(
    mainClinicId: string,
    clinicSpecializationId: string,
    id: string,
    {
      onWebsite = false,
      manager,
    }: { onWebsite?: boolean; manager?: EntityManager } = {},
  ): Promise<void> {
    const [service] = await this.services.findAll(mainClinicId, [id], manager);
    if (
      service?.clinicSpecializationId !== clinicSpecializationId ||
      service.disabledAt ||
      (onWebsite && !service.isVisible)
    ) {
      throw new AppException(HttpStatus.CONFLICT, 'SERVICE_NOT_AVAILABLE');
    }
  }

  private async find(user: AuthUser, id: string): Promise<ClinicService> {
    const service = await this.services.findById(user.roleClinicIds, id);
    return orNotFound(service ?? undefined);
  }

  private async findEditable(
    user: AuthUser,
    id: string,
  ): Promise<ClinicService> {
    const service = await this.find(user, id);
    if (!user.clinicIds.includes(service.clinicId)) {
      throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    }
    return service;
  }

  private async setDisabledAt(
    user: AuthUser,
    id: string,
    disabledAt: Date | null,
  ): Promise<void> {
    await this.findEditable(user, id);
    await this.services.update(user.clinicIds, id, { disabledAt });
  }

  private async withImages(rows: ClinicService[]): Promise<ServiceDetails[]> {
    const images = await this.files.imagesOf(
      rows.map(({ imageFileId }) => imageFileId),
    );
    return rows.map((service) => ({
      service,
      image: images.get(service.imageFileId) ?? null,
    }));
  }

  private imageOf(user: AuthUser, id: string): LinkImage {
    return async (manager, fileId) =>
      orNotFound(
        await this.services.replaceImage(manager, user.clinicIds, id, fileId),
      );
  }
}

function orNotFound<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
  }
  return value;
}
