import { ValidationPipe } from '@nestjs/common';
import { IsIn, IsOptional } from 'class-validator';
import { DataSource, EntitySchema } from 'typeorm';
import { buildListQuery, type ListConfig, sortOptions } from './list-query.js';
import { ListQueryDto, ToArray } from './list-query.dto.js';

interface Appointment {
  id: string;
  clinicId: string;
  status: string;
  patientName: string;
  startsAt: Date;
}

const AppointmentSchema = new EntitySchema<Appointment>({
  name: 'Appointment',
  columns: {
    id: { type: 'uuid', primary: true },
    clinicId: { type: 'uuid', name: 'clinic_id' },
    status: { type: 'text' },
    patientName: { type: 'text', name: 'patient_name' },
    startsAt: { type: 'timestamptz', name: 'starts_at' },
  },
});

const config: ListConfig = {
  alias: 'a',
  filters: {
    clinicId: { column: 'a.clinicId', op: 'eq' },
    status: { column: 'a.status', op: 'in' },
    from: { column: 'a.startsAt', op: 'gte' },
    to: { column: 'a.startsAt', op: 'lt' },
  },
  search: ['a.patientName', 'a.status'],
  sort: { startsAt: 'a.startsAt' },
  defaultSort: '-startsAt',
};

class AppointmentListDto extends ListQueryDto {
  @IsOptional()
  @ToArray()
  @IsIn(['booked', 'done'], { each: true })
  status?: string[];

  @IsOptional()
  @IsIn(sortOptions(config.sort))
  declare sort?: string;
}

describe('buildListQuery', () => {
  const dataSource = new DataSource({
    type: 'postgres',
    entities: [AppointmentSchema],
    isolateWhereStatements: true,
  });

  // Builds entity metadata only: these tests read the SQL and need no database.
  beforeAll(() =>
    (
      dataSource as unknown as { buildMetadatas(): Promise<void> }
    ).buildMetadatas(),
  );

  const build = (query: object = {}, clinicIds = ['main', 'branch']) =>
    buildListQuery(
      dataSource.getRepository(AppointmentSchema),
      clinicIds,
      Object.assign(new ListQueryDto(), query),
      config,
    );

  it('always filters by the allowed clinics', () => {
    const [sql, params] = build().getQueryAndParameters();
    expect(sql).toContain('WHERE "a"."clinic_id" = ANY($1) ORDER');
    expect(params).toEqual([['main', 'branch']]);
  });

  it('refuses an empty clinic list', () => {
    expect(() => build({}, [])).toThrow('at least one clinic id');
  });

  it('lets a client clinicId only narrow the allowed clinics', () => {
    const [sql, params] = build({ clinicId: 'other' }).getQueryAndParameters();
    expect(sql).toContain(
      'WHERE "a"."clinic_id" = ANY($1) AND ("a"."clinic_id" = $2)',
    );
    expect(params).toEqual([['main', 'branch'], 'other']);
  });

  it('keeps the clinic filter when a caller adds conditions', () => {
    expect(build().andWhere('1=1 OR 2=2').getQuery()).toContain(
      '= ANY(:lq_clinicIds) AND (1=1 OR 2=2)',
    );
    expect(() => build().where('1=1')).toThrow('Use andWhere()');
    expect(() => build().orWhere('1=1')).toThrow('Use andWhere()');
  });

  it('applies the configured operators and ignores unlisted fields', () => {
    const [sql, params] = build({
      status: ['booked'],
      from: '2026-01-01',
      to: '2026-02-01',
      role: 'admin',
    }).getQueryAndParameters();
    expect(sql).toContain('"a"."status" = ANY($2)');
    expect(sql).toContain('"a"."starts_at" >= $3');
    expect(sql).toContain('"a"."starts_at" < $4');
    expect(params).toHaveLength(4);
  });

  it('groups search columns and escapes wildcards', () => {
    const [sql, params] = build({ search: '50%_\\' }).getQueryAndParameters();
    expect(sql).toMatch(
      /AND \(+search_normalize\("a"\."patient_name"\).+ OR .*search_normalize\("a"\."status"\).+\)\) ORDER/,
    );
    expect(params[1]).toBe('%50\\%\\_\\\\%');
  });

  it('sorts by listed fields only, with the id as tie-breaker', () => {
    expect(build().getQuery()).toContain(
      'ORDER BY "a"."starts_at" DESC, "a"."id" ASC',
    );
    expect(build({ sort: 'startsAt' }).getQuery()).toContain(
      '"a"."starts_at" ASC',
    );
    expect(() => build({ sort: 'id; DROP' })).toThrow('Unknown sort');
    expect(() => build({ sort: '__proto__' })).toThrow('Unknown sort');
  });

  it('turns page and limit into take and skip', () => {
    const { take, skip } = build({ page: 3, limit: 10 }).expressionMap;
    expect({ take, skip }).toEqual({ take: 10, skip: 20 });
  });
});

describe('ListQueryDto', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const parse = (value: object) =>
    pipe.transform(value, {
      type: 'query',
      metatype: AppointmentListDto,
    }) as Promise<AppointmentListDto>;

  it('converts values and applies defaults', async () => {
    expect(await parse({})).toMatchObject({ page: 1, limit: 20 });
    expect(
      await parse({ page: '2', status: 'booked', sort: '-startsAt' }),
    ).toMatchObject({ page: 2, status: ['booked'], sort: '-startsAt' });
    expect((await parse({ search: '  ' })).search).toBeUndefined();
  });

  it.each([
    { page: '0' },
    { page: '1e300' },
    { limit: '101' },
    { search: 'a' },
    { search: ['ab', 'cd'] },
    { status: 'unknown' },
    { sort: 'clinicId' },
    { unknown: 'x' },
  ])('rejects %o', async (query) => {
    await expect(parse(query)).rejects.toThrow('Bad Request');
  });
});
