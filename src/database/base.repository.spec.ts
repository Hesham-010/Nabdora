import { DataSource, EntitySchema } from 'typeorm';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner.js';
import { BaseRepository } from './base.repository.js';

interface Note {
  id: string;
  clinicId: string;
  text: string;
}
interface Patient extends Note {
  deletedAt: Date | null;
}

const columns = {
  id: { type: 'uuid', primary: true, generated: 'uuid' },
  clinicId: { type: 'uuid', name: 'clinic_id' },
  text: { type: 'text' },
} as const;
const NoteSchema = new EntitySchema<Note>({ name: 'Note', columns });
const PatientSchema = new EntitySchema<Patient>({
  name: 'Patient',
  columns: {
    ...columns,
    deletedAt: { type: 'timestamptz', name: 'deleted_at', deleteDate: true },
  },
});

class NotesRepository extends BaseRepository<Note> {}
class PatientsRepository extends BaseRepository<Patient> {}

describe('BaseRepository', () => {
  const dataSource = new DataSource({
    type: 'postgres',
    entities: [NoteSchema, PatientSchema],
    isolateWhereStatements: true,
  });
  const notes = new NotesRepository(dataSource.getRepository(NoteSchema));
  const patients = new PatientsRepository(
    dataSource.getRepository(PatientSchema),
  );
  const allowed = ['main', 'branch'];

  // Real TypeORM, fake connection: these tests read the SQL and need no database.
  const run = vi.spyOn(PostgresQueryRunner.prototype, 'query');
  const respond = (affected: number, records: object[] = []) =>
    run.mockResolvedValue({ raw: records, records, affected });
  const sent = () => run.mock.calls[0] as [string, unknown[]];

  beforeAll(() =>
    (
      dataSource as unknown as { buildMetadatas(): Promise<void> }
    ).buildMetadatas(),
  );
  beforeEach(() => {
    run.mockReset();
    respond(1);
  });
  afterAll(() => run.mockRestore());

  it('reads one row in the allowed clinics only', async () => {
    respond(0);
    expect(await notes.findById(allowed, 'n1')).toBeNull();
    const [sql, params] = sent();
    expect(sql).toMatch(/"id" = \$1.+"clinic_id" IN \(\$2, \$3\)/);
    expect(params).toEqual(['n1', 'main', 'branch']);
  });

  it('updates in the allowed clinics only and reports a missing row', async () => {
    expect(await notes.update(allowed, 'n1', { text: 'x' })).toBe(true);
    const [sql, params] = sent();
    expect(sql).toMatch(/^UPDATE .+"id" = \$2.+"clinic_id" IN \(\$3, \$4\)/);
    expect(params).toEqual(['x', 'n1', 'main', 'branch']);

    respond(0);
    expect(await notes.update(allowed, 'n1', { text: 'x' })).toBe(false);
  });

  it('never moves a row to another id or clinic', async () => {
    for (const extra of [{ clinicId: 'other' }, { id: 'n2' }]) {
      const changes = { text: 'x', ...extra } as { text: string };
      await expect(notes.update(allowed, 'n1', changes)).rejects.toThrow(
        'cannot change id or clinicId',
      );
    }
    expect(run).not.toHaveBeenCalled();
  });

  it('accepts an update with nothing to change', async () => {
    respond(0);
    expect(await notes.update(allowed, 'n1', { text: undefined })).toBe(false);
    expect(sent()[0]).toMatch(/^SELECT/);
  });

  it('deletes in the allowed clinics only', async () => {
    expect(await notes.delete(allowed, 'n1')).toBe(true);
    const [sql, params] = sent();
    expect(sql).toMatch(/^DELETE .+"id" = \$1.+"clinic_id" IN \(\$2, \$3\)/);
    expect(params).toEqual(['n1', 'main', 'branch']);
  });

  it('soft-deletes when the entity has a delete date, and skips deleted rows', async () => {
    await patients.delete(allowed, 'p1');
    expect(sent()[0]).toMatch(
      /^UPDATE .+"clinic_id" IN \(.+"deleted_at" IS NULL/,
    );

    run.mockClear();
    await patients.update(allowed, 'p1', { text: 'x' });
    expect(sent()[0]).toMatch(/"deleted_at" IS NULL/);
  });

  it('matches nothing when no clinic is allowed', async () => {
    await notes.delete([], 'n1');
    expect(sent()[0]).toContain('0=1');
  });

  it('refuses a missing id instead of touching the whole clinic', async () => {
    const id = undefined as unknown as string;
    await expect(notes.findById(allowed, id)).rejects.toThrow();
    await expect(notes.update(allowed, id, { text: 'x' })).rejects.toThrow();
    await expect(notes.delete(allowed, id)).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  });

  it('inserts for an allowed clinic only', async () => {
    await expect(
      notes.insert(allowed, { clinicId: 'other', text: 'x' }),
    ).rejects.toThrow('not allowed');
    expect(run).not.toHaveBeenCalled();

    respond(1, [{ id: 'n1' }]);
    expect(
      await notes.insert(allowed, { clinicId: 'main', text: 'x' }),
    ).toMatchObject({ id: 'n1', clinicId: 'main', text: 'x' });
    expect(sent()[0]).toMatch(/^INSERT/);
  });
});
