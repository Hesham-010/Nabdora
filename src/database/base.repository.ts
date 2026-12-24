import {
  type DeepPartial,
  type FindOptionsWhere,
  In,
  IsNull,
  type QueryDeepPartialEntity,
  type Repository,
} from 'typeorm';
import type { ListQueryDto } from './list-query.dto.js';
import { buildListQuery, type ListConfig } from './list-query.js';

/**
 * Data access for one table of clinic data. Every method needs `clinicIds`, the
 * clinics the signed-in user may use, computed by the server and never taken
 * from the client. A row of another clinic behaves as if it does not exist.
 */
export abstract class BaseRepository<
  T extends { id: string; clinicId: string },
> {
  // Protected: TypeORM's own methods are not limited to the allowed clinics.
  constructor(protected readonly repository: Repository<T>) {}

  /** One page of rows and the total count. A list with joins calls `buildListQuery` in the subclass. */
  list(
    clinicIds: string[],
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[T[], number]> {
    return buildListQuery(
      this.repository,
      clinicIds,
      query,
      config,
    ).getManyAndCount();
  }

  findById(clinicIds: string[], id: string): Promise<T | null> {
    return this.repository.findOneBy(this.allowedRow(clinicIds, id));
  }

  async insert(
    clinicIds: string[],
    data: DeepPartial<T> & { clinicId: string },
  ): Promise<T> {
    if (!clinicIds.includes(data.clinicId)) {
      throw new Error('Cannot insert a row for a clinic that is not allowed');
    }
    const row = this.repository.create(data);
    // Not save(): given an existing id, it would overwrite that row in any clinic.
    await this.repository.insert(row as QueryDeepPartialEntity<T>);
    return row;
  }

  /** Returns false when the row does not exist in the allowed clinics. */
  async update(
    clinicIds: string[],
    id: string,
    changes: QueryDeepPartialEntity<T> & { id?: never; clinicId?: never },
  ): Promise<boolean> {
    // The type alone does not stop a wider object from carrying these at runtime.
    if (changes.id !== undefined || changes.clinicId !== undefined) {
      throw new Error('update() cannot change id or clinicId');
    }
    // TypeORM throws on an UPDATE that sets nothing, such as an empty PATCH body.
    if (Object.values(changes).every((value) => value === undefined)) {
      return (await this.findById(clinicIds, id)) !== null;
    }
    const { affected } = await this.repository.update(
      this.allowedRow(clinicIds, id),
      changes,
    );
    return affected === 1;
  }

  /** Soft delete when the entity has `@DeleteDateColumn`. Returns false like `update`. */
  async delete(clinicIds: string[], id: string): Promise<boolean> {
    const row = this.allowedRow(clinicIds, id);
    const { affected } = this.repository.metadata.deleteDateColumn
      ? await this.repository.softDelete(row)
      : await this.repository.delete(row);
    return affected === 1;
  }

  private allowedRow(clinicIds: string[], id: string): FindOptionsWhere<T> {
    const { deleteDateColumn } = this.repository.metadata;
    return {
      id,
      clinicId: In(clinicIds),
      // TypeORM hides soft-deleted rows from reads only, not from updates.
      ...(deleteDateColumn && { [deleteDateColumn.propertyName]: IsNull() }),
    } as unknown as FindOptionsWhere<T>;
  }
}
