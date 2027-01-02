import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  In,
  IsNull,
  LessThan,
  Not,
  type QueryDeepPartialEntity,
  Repository,
} from 'typeorm';
import type { ListQueryDto } from '../database/list-query.dto.js';
import {
  buildSystemListQuery,
  type ListConfig,
} from '../database/list-query.js';
import { Clinic, type ClinicStatus } from './clinic.entity.js';

/** The same rule as `statusOf()`. */
const STATUS_SQL: Record<ClinicStatus, string> = {
  disabled: 'clinic.disabledAt IS NOT NULL',
  unconfirmed: 'clinic.disabledAt IS NULL AND clinic.confirmedAt IS NULL',
  pending:
    'clinic.disabledAt IS NULL AND clinic.confirmedAt IS NOT NULL AND clinic.approvedAt IS NULL',
  active:
    'clinic.disabledAt IS NULL AND clinic.confirmedAt IS NOT NULL AND clinic.approvedAt IS NOT NULL',
};

/** `clinics` is the tenant itself and has no clinic_id, so this does not extend `BaseRepository`. */
@Injectable()
export class ClinicsRepository {
  constructor(
    @InjectRepository(Clinic) private readonly repository: Repository<Clinic>,
  ) {}

  findById(id: string): Promise<Clinic | null> {
    return this.repository.findOneBy({ id });
  }

  findBySlug(slug: string): Promise<Clinic | null> {
    return this.repository.findOneBy({ slug });
  }

  /** The main clinic and every branch of it, from the id of any of them. */
  findFamily(id: string): Promise<Clinic[]> {
    const mainId =
      '(SELECT coalesce(own.parent_id, own.id) FROM clinics own WHERE own.id = :id)';
    return this.repository
      .createQueryBuilder('clinic')
      .where(`clinic.id = ${mainId}`, { id })
      .orWhere(`clinic.parentId = ${mainId}`)
      .orderBy('clinic.createdAt', 'ASC')
      .addOrderBy('clinic.id', 'ASC')
      .getMany();
  }

  async findAllIds(): Promise<string[]> {
    const rows = await this.repository.find({ select: { id: true } });
    return rows.map(({ id }) => id);
  }

  /** Every main clinic. For the super admin only. */
  listMain(
    query: ListQueryDto & { status?: ClinicStatus },
    config: ListConfig,
  ): Promise<[Clinic[], number]> {
    const list = buildSystemListQuery(this.repository, query, config).andWhere(
      'clinic.parentId IS NULL',
    );
    if (query.status) list.andWhere(STATUS_SQL[query.status]);
    return list.getManyAndCount();
  }

  listBranches(
    clinicIds: string[],
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[Clinic[], number]> {
    return buildSystemListQuery(this.repository, query, config)
      .andWhere('clinic.parentId IS NOT NULL')
      .andWhere('clinic.id = ANY(:clinicIds)', { clinicIds })
      .getManyAndCount();
  }

  async countBranches(mainIds: string[]): Promise<Map<string, number>> {
    const rows = await this.repository
      .createQueryBuilder('clinic')
      .select('clinic.parentId', 'id')
      .addSelect('count(*)::int', 'count')
      .where('clinic.parentId = ANY(:mainIds)', { mainIds })
      .groupBy('clinic.parentId')
      .getRawMany<{ id: string; count: number }>();
    return new Map(rows.map(({ id, count }) => [id, count]));
  }

  async insert(
    data: Partial<Clinic>,
    manager: EntityManager = this.repository.manager,
  ): Promise<Clinic> {
    const clinic = manager.create(Clinic, data);
    await manager.insert(Clinic, clinic);
    return clinic;
  }

  /** Returns false when it is not in `clinicIds`. */
  async update(
    clinicIds: string[],
    id: string,
    changes: QueryDeepPartialEntity<Clinic>,
  ): Promise<boolean> {
    // TypeORM throws on an UPDATE that sets nothing.
    if (Object.values(changes).every((value) => value === undefined)) {
      return clinicIds.includes(id);
    }
    if (!clinicIds.includes(id)) return false;
    const { affected } = await this.repository.update({ id }, changes);
    return affected === 1;
  }

  /** Returns false when it was approved before, is not confirmed, or does not exist. */
  async approve(id: string): Promise<boolean> {
    const { affected } = await this.repository.update(
      {
        id,
        parentId: IsNull(),
        approvedAt: IsNull(),
        confirmedAt: Not(IsNull()),
      },
      { approvedAt: new Date() },
    );
    return affected === 1;
  }

  /** Returns false when it was confirmed before. */
  async confirm(manager: EntityManager, id: string): Promise<boolean> {
    const { affected } = await manager.update(
      Clinic,
      { id, confirmedAt: IsNull() },
      { confirmedAt: new Date() },
    );
    return affected === 1;
  }

  /** Locks what it returns, so nobody confirms one while it is being deleted. */
  async lockUnconfirmed(
    manager: EntityManager,
    createdBefore: Date,
  ): Promise<string[]> {
    const rows = await manager.find(Clinic, {
      select: { id: true },
      where: { confirmedAt: IsNull(), createdAt: LessThan(createdBefore) },
      lock: { mode: 'pessimistic_write', onLocked: 'skip_locked' },
    });
    return rows.map(({ id }) => id);
  }

  async deleteWith(manager: EntityManager, ids: string[]): Promise<void> {
    await manager.delete(Clinic, { id: In(ids) });
  }

  /** The next file number of a main clinic. Whoever asks after waits for this transaction. */
  async nextNumber(
    manager: EntityManager,
    id: string,
    counter: 'last_patient_number' | 'last_invoice_number',
  ): Promise<number> {
    const [[row]] = await manager.query<[[{ number: number }]]>(
      `UPDATE clinics SET ${counter} = ${counter} + 1
       WHERE id = $1 RETURNING ${counter} AS number`,
      [id],
    );
    return row.number;
  }

  /** Returns the logo before it, or undefined when there is no such main clinic. */
  async replaceLogo(
    manager: EntityManager,
    id: string,
    logoFileId: string | null,
  ): Promise<string | null | undefined> {
    const clinic = await manager.findOne(Clinic, {
      where: { id, parentId: IsNull() },
      // Not pessimistic_write: with the new file's foreign key, two uploads would deadlock.
      lock: { mode: 'for_no_key_update' },
    });
    if (!clinic) return undefined;
    await manager.update(Clinic, { id }, { logoFileId });
    return clinic.logoFileId;
  }
}
