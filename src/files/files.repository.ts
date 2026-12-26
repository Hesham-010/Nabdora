import { Injectable } from '@nestjs/common';
import type { DeepPartial, EntityManager } from 'typeorm';
import { StoredFile } from './file.entity.js';

/**
 * Not a `BaseRepository`: images of the whole system have no clinic. Which
 * clinic a file belongs to is checked on the row that points at it.
 */
@Injectable()
export class FilesRepository {
  async insert(
    manager: EntityManager,
    data: DeepPartial<StoredFile>,
  ): Promise<StoredFile> {
    const file = manager.create(StoredFile, data);
    await manager.insert(StoredFile, file);
    return file;
  }

  async delete(manager: EntityManager, id: string): Promise<StoredFile> {
    const file = await manager.findOneByOrFail(StoredFile, { id });
    await manager.delete(StoredFile, { id });
    return file;
  }
}
