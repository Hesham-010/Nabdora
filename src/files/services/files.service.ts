import { randomUUID } from 'node:crypto';
import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  type OnModuleInit,
} from '@nestjs/common';
import type { StorageDisk } from '@nestjs/storage';
import { DataSource, type EntityManager } from 'typeorm';
import { AppException } from '../../errors/app.exception.js';
import { QueueService } from '../../rabbitmq/queue.service.js';
import type { StoredFile } from '../file.entity.js';
import { FilesRepository } from '../files.repository.js';
import {
  IMAGE_TYPE,
  type ImagePurpose,
  imageRules,
  redraw,
  type SavedImage,
} from '../images.js';
import { PUBLIC_DISK } from '../public-disk.js';

/**
 * Points the row that owns the image at `fileId`, and returns the id it pointed
 * at before. It must read the row with the lock `for_no_key_update`, or two
 * uploads at once would lose a file or deadlock.
 */
export type LinkImage = (
  manager: EntityManager,
  fileId: string | null,
) => Promise<string | null>;

export interface ImageTarget {
  purpose: ImagePurpose;
  /** Null only for images of the whole system. */
  clinicId: string | null;
  uploadedBy: string;
  link: LinkImage;
}

export interface ImageResponse {
  url: string;
  /** The copy for lists. Null when the image is small already. */
  smallUrl: string | null;
  width: number;
  height: number;
}

const DELETE_QUEUE = 'files.delete';
/** A new image gets a new address, so the old one never shows from a cache. */
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

const keysOf = ({ storageKey, smallStorageKey }: StoredFile) =>
  smallStorageKey ? [storageKey, smallStorageKey] : [storageKey];

/** The only way to store, replace or delete a public image. */
@Injectable()
export class FilesService implements OnModuleInit {
  private readonly logger = new Logger(FilesService.name);

  constructor(
    @Inject(PUBLIC_DISK) private readonly disk: StorageDisk | null,
    private readonly files: FilesRepository,
    private readonly dataSource: DataSource,
    private readonly queue: QueueService,
  ) {}

  async onModuleInit(): Promise<void> {
    const { disk } = this;
    if (!disk) return;
    await this.queue.consume(DELETE_QUEUE, (keys: string[]) =>
      disk.delete(keys),
    );
  }

  /** Stores the upload, links it, then deletes the image it replaces. */
  async setImage(
    { link, ...owner }: ImageTarget,
    upload: Buffer | undefined,
  ): Promise<ImageResponse> {
    const disk = this.requireDisk();
    if (!upload) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'FILE_REQUIRED');
    }
    const { side, smallSide } = imageRules[owner.purpose];
    const image = await redraw(upload, side);
    const small = smallSide ? await redraw(upload, smallSide) : null;
    const name = randomUUID();
    const storageKey = `${name}.webp`;
    const smallStorageKey = small && `${name}-small.webp`;

    let saved: { file: StoredFile; old: StoredFile | null };
    try {
      await this.store(disk, storageKey, image);
      if (small) await this.store(disk, smallStorageKey!, small);
      saved = await this.dataSource.transaction(async (manager) => {
        const file = await this.files.insert(manager, {
          ...owner,
          storageKey,
          smallStorageKey,
          mimeType: IMAGE_TYPE,
          sizeBytes: image.data.length + (small?.data.length ?? 0),
          width: image.width,
          height: image.height,
        });
        return { file, old: await this.relink(manager, link, file.id) };
      });
    } catch (error) {
      await this.discard(
        disk,
        smallStorageKey ? [storageKey, smallStorageKey] : [storageKey],
      );
      throw error;
    }
    if (saved.old) await this.discard(disk, keysOf(saved.old));
    return this.toResponse(disk, saved.file);
  }

  /** The images behind these file ids, by id. Empty while the storage is not set up. */
  async imagesOf(
    ids: (string | null)[],
  ): Promise<Map<string | null, ImageResponse>> {
    const { disk } = this;
    const wanted = ids.filter((id) => id !== null);
    if (!disk || wanted.length === 0) return new Map();
    const files = await this.files.findByIds(this.dataSource.manager, wanted);
    return new Map(files.map((file) => [file.id, this.toResponse(disk, file)]));
  }

  /** Deletes a row together with its images. `deleteRow` returns the ids they had. */
  async deleteWithImages(
    deleteRow: (manager: EntityManager) => Promise<(string | null)[]>,
  ): Promise<void> {
    const keys = await this.dataSource.transaction(async (manager) => {
      const deleted: string[] = [];
      for (const id of await deleteRow(manager)) {
        if (id) deleted.push(...keysOf(await this.files.delete(manager, id)));
      }
      if (deleted.length > 0) this.requireDisk();
      return deleted;
    });
    if (keys.length > 0) await this.discard(this.requireDisk(), keys);
  }

  /** Does nothing when there is no image. */
  async removeImage(link: LinkImage): Promise<void> {
    const disk = this.requireDisk();
    const old = await this.dataSource.transaction((manager) =>
      this.relink(manager, link, null),
    );
    if (old) await this.discard(disk, keysOf(old));
  }

  private requireDisk(): StorageDisk {
    if (!this.disk) {
      throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'FILES_OFF');
    }
    return this.disk;
  }

  private async relink(
    manager: EntityManager,
    link: LinkImage,
    fileId: string | null,
  ): Promise<StoredFile | null> {
    const oldId = await link(manager, fileId);
    return oldId ? this.files.delete(manager, oldId) : null;
  }

  private async store(
    disk: StorageDisk,
    key: string,
    { data }: SavedImage,
  ): Promise<void> {
    try {
      await disk.put(key, data, {
        contentType: IMAGE_TYPE,
        cacheControl: CACHE_CONTROL,
      });
    } catch (error) {
      this.logger.error('Could not store an image', (error as Error).stack);
      throw new AppException(
        HttpStatus.SERVICE_UNAVAILABLE,
        'SERVICE_UNAVAILABLE',
      );
    }
  }

  /** Never throws: the main action is already done, or already failed. */
  private async discard(disk: StorageDisk, keys: string[]): Promise<void> {
    try {
      await disk.delete(keys);
    } catch {
      await this.queue.send(DELETE_QUEUE, keys).catch(() =>
        // shortcut: left in the storage for good, add a cleanup job if this line shows often
        this.logger.error(`Files left without an owner: ${keys.join(', ')}`),
      );
    }
  }

  private toResponse(disk: StorageDisk, file: StoredFile): ImageResponse {
    return {
      url: disk.url(file.storageKey),
      smallUrl: file.smallStorageKey && disk.url(file.smallStorageKey),
      width: file.width,
      height: file.height,
    };
  }
}
