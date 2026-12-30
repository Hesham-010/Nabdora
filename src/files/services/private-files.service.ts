import { randomUUID } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { StorageDisk } from '@nestjs/storage';
import { AppConfig } from '../../config/app-config.js';
import { AppException } from '../../errors/app.exception.js';
import { openFile, sealFile } from '../file-seal.js';
import { PUBLIC_DISK } from '../public-disk.js';

/**
 * The only way to store or read a patient's file. The bucket is open to anyone
 * with an address, so the file is encrypted before it leaves the server.
 */
@Injectable()
export class PrivateFilesService {
  private readonly logger = new Logger(PrivateFilesService.name);
  private readonly key: Buffer | null;

  constructor(
    @Inject(PUBLIC_DISK) private readonly disk: StorageDisk | null,
    { PATIENT_FILES_KEY }: AppConfig,
  ) {
    this.key = PATIENT_FILES_KEY
      ? Buffer.from(PATIENT_FILES_KEY, 'base64url')
      : null;
  }

  /** Returns its key in the storage. */
  async store(data: Buffer): Promise<string> {
    const { disk, key } = this.require();
    const name = `private/${randomUUID()}`;
    try {
      await disk.put(name, sealFile(key, name, data), {
        contentType: 'application/octet-stream',
        cacheControl: 'private, no-store',
      });
    } catch (error) {
      throw this.unavailable('store', error);
    }
    return name;
  }

  // shortcut: the whole file is in memory while it opens, stream it when files grow past 20 MB.
  async read(name: string): Promise<Buffer> {
    const { disk, key } = this.require();
    let sealed: Buffer;
    try {
      const { body } = await disk.get(name);
      sealed = Buffer.concat(await body.toArray());
    } catch (error) {
      throw this.unavailable('read', error);
    }
    try {
      return openFile(key, name, sealed);
    } catch {
      this.logger.error(`Changed, or sealed with another key: ${name}`);
      throw new AppException(HttpStatus.CONFLICT, 'FILE_DAMAGED');
    }
  }

  /** Of an upload that was not saved. Never throws: the error that led here matters more. */
  async discard(names: string[]): Promise<void> {
    await this.disk
      ?.delete(names)
      .catch(() =>
        this.logger.error(`Files left without an owner: ${names.join(', ')}`),
      );
  }

  private require(): { disk: StorageDisk; key: Buffer } {
    const { disk, key } = this;
    if (!disk || !key) {
      throw new AppException(HttpStatus.SERVICE_UNAVAILABLE, 'FILES_OFF');
    }
    return { disk, key };
  }

  private unavailable(verb: string, error: unknown): AppException {
    this.logger.error(`Could not ${verb} a file`, (error as Error).stack);
    return new AppException(
      HttpStatus.SERVICE_UNAVAILABLE,
      'SERVICE_UNAVAILABLE',
    );
  }
}
