import { Brackets, type Repository, type SelectQueryBuilder } from 'typeorm';
import type { ListQueryDto } from './list-query.dto.js';

const OPERATORS = {
  eq: (column: string, param: string) => `${column} = :${param}`,
  in: (column: string, param: string) => `${column} = ANY(:${param})`,
  gte: (column: string, param: string) => `${column} >= :${param}`,
  lt: (column: string, param: string) => `${column} < :${param}`,
};

export interface ListConfig {
  alias: string;
  filters: Record<string, { column: string; op: keyof typeof OPERATORS }>;
  search: string[];
  sort: Record<string, string>;
  defaultSort: string;
}

/** Every accepted `sort` value: `name` ascending, `-name` descending. */
export const sortOptions = (sort: ListConfig['sort']): string[] =>
  Object.keys(sort).flatMap((name) => [name, `-${name}`]);

/**
 * Prepares a list query without running it. `clinicIds` are the clinics the
 * signed-in user may see, computed by the server and never taken from the client.
 */
export function buildListQuery<T extends { id: string; clinicId: string }>(
  repository: Repository<T>,
  clinicIds: string[],
  query: ListQueryDto,
  config: ListConfig,
): SelectQueryBuilder<T> {
  if (clinicIds.length === 0) {
    throw new Error('buildListQuery needs at least one clinic id');
  }

  const { alias } = config;
  const qb = repository
    .createQueryBuilder(alias)
    .where(`${alias}.clinicId = ANY(:lq_clinicIds)`, {
      lq_clinicIds: clinicIds,
    });

  for (const [name, { column, op }] of Object.entries(config.filters)) {
    const value = (query as unknown as Record<string, unknown>)[name];
    if (value === undefined) continue;
    qb.andWhere(OPERATORS[op](column, `lq_${name}`), { [`lq_${name}`]: value });
  }

  if (query.search && config.search.length > 0) {
    const term = `%${query.search.replace(/[\\%_]/g, '\\$&')}%`;
    qb.andWhere(
      new Brackets((or) => {
        for (const column of config.search) {
          or.orWhere(
            `search_normalize(${column}) LIKE search_normalize(:lq_search)`,
          );
        }
      }),
      { lq_search: term },
    );
  }

  const sort = query.sort ?? config.defaultSort;
  const name = sort.replace(/^-/, '');
  if (!Object.hasOwn(config.sort, name))
    throw new Error(`Unknown sort: ${name}`);
  qb.orderBy(config.sort[name], sort.startsWith('-') ? 'DESC' : 'ASC')
    .addOrderBy(`${alias}.id`, 'ASC')
    .take(query.limit)
    .skip((query.page - 1) * query.limit);

  // where() would drop the clinic condition and orWhere() would bypass it.
  qb.where = qb.orWhere = () => {
    throw new Error('Use andWhere() after buildListQuery');
  };
  return qb;
}
