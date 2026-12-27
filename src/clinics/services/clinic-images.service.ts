import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import {
  FilesService,
  type ImageResponse,
} from '../../files/services/files.service.js';
import type { ClinicImage } from '../clinic.entity.js';
import { ClinicImagesRepository } from '../clinic-images.repository.js';
import { ClinicsService, type PlaceKind } from './clinics.service.js';

export const MAX_IMAGES = 10;

export type PlaceImage = ImageResponse & { id: string };

/** The photos of a place, the main clinic or a branch. The first is the cover. */
@Injectable()
export class ClinicImagesService {
  constructor(
    private readonly images: ClinicImagesRepository,
    private readonly clinics: ClinicsService,
    private readonly files: FilesService,
    private readonly dataSource: DataSource,
  ) {}

  async list(
    user: AuthUser,
    kind: PlaceKind,
    id: string,
  ): Promise<PlaceImage[]> {
    await this.clinics.find(user, kind, id);
    return (await this.imagesOf([id])).get(id) ?? [];
  }

  /** By place. The caller checks that whoever asks may see these places. */
  async imagesOf(clinicIds: string[]): Promise<Map<string, PlaceImage[]>> {
    const rows = await this.images.findOf(clinicIds);
    const files = await this.files.imagesOf(rows.map(({ fileId }) => fileId));
    const places = new Map<string, PlaceImage[]>();
    for (const { id, clinicId, fileId } of rows) {
      const file = files.get(fileId);
      if (!file) continue; // the storage is not set up
      places.set(clinicId, [...(places.get(clinicId) ?? []), { id, ...file }]);
    }
    return places;
  }

  async add(
    user: AuthUser,
    kind: PlaceKind,
    clinicId: string,
    upload: Buffer | undefined,
  ): Promise<PlaceImage> {
    await this.clinics.find(user, kind, clinicId);
    let image: ClinicImage | undefined;
    const file = await this.files.setImage(
      {
        purpose: 'clinicImage',
        clinicId,
        uploadedBy: user.id,
        link: async (manager, fileId) => {
          const present = await this.images.lockOf(manager, clinicId);
          if (present.length >= MAX_IMAGES) {
            throw new AppException(HttpStatus.CONFLICT, 'TOO_MANY_IMAGES', {
              max: MAX_IMAGES,
            });
          }
          image = await this.images.insertWith(manager, {
            clinicId,
            fileId: fileId!,
            position: (present.at(-1)?.position ?? 0) + 1,
          });
          return null;
        },
      },
      upload,
    );
    return { id: image!.id, ...file };
  }

  /** `imageIds` is every photo of the place, in the new order. */
  async reorder(
    user: AuthUser,
    kind: PlaceKind,
    clinicId: string,
    imageIds: string[],
  ): Promise<PlaceImage[]> {
    await this.clinics.find(user, kind, clinicId);
    await this.dataSource.transaction(async (manager) => {
      const present = await this.images.lockOf(manager, clinicId);
      if (
        present.length !== imageIds.length ||
        !present.every(({ id }) => imageIds.includes(id))
      ) {
        throw new AppException(HttpStatus.CONFLICT, 'IMAGES_CHANGED');
      }
      for (const [index, id] of imageIds.entries()) {
        await this.images.setPosition(manager, id, index + 1);
      }
    });
    return this.list(user, kind, clinicId);
  }

  async remove(
    user: AuthUser,
    kind: PlaceKind,
    clinicId: string,
    imageId: string,
  ): Promise<void> {
    await this.clinics.find(user, kind, clinicId);
    await this.files.deleteWithImages(async (manager) => {
      const present = await this.images.lockOf(manager, clinicId);
      const image = present.find(({ id }) => id === imageId);
      if (!image) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
      await this.images.deleteWith(manager, imageId);
      return [image.fileId];
    });
  }
}
