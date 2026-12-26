import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';
import { applySqlFiles } from '../src/database/apply-sql-files.js';

describe('applySqlFiles (e2e)', () => {
  const url = process.env.DATABASE_URL!;
  let root: DataSource;
  let database: DataSource;
  let folder: string;
  let count = 0;

  const names = async () =>
    (
      await database.query('SELECT name FROM applied_sql_files ORDER BY name')
    ).map(({ name }: { name: string }) => name);
  const exists = async (table: string) =>
    (await database.query('SELECT to_regclass($1) AS found', [table]))[0]
      .found !== null;

  beforeAll(async () => {
    root = await new DataSource({ type: 'postgres', url }).initialize();
  });
  afterAll(() => root.destroy());
  beforeEach(async () => {
    const name = `empty_${++count}`;
    await root.query(`CREATE DATABASE ${name}`);
    const address = new URL(url);
    address.pathname = name;
    database = await new DataSource({
      type: 'postgres',
      url: address.href,
    }).initialize();
    folder = await mkdtemp(join(tmpdir(), 'nabdora-sql-'));
  });
  afterEach(async () => {
    await database.destroy();
    await rm(folder, { recursive: true });
  });

  it('builds an empty database once, also when two servers start together', async () => {
    await Promise.all([applySqlFiles(database), applySqlFiles(database)]);
    const applied = await names();
    expect(applied[0]).toBe('001_search_normalize.sql');
    expect(await exists('clinics')).toBe(true);
    const [{ text }] = await database.query(
      `SELECT search_normalize('أسنان') AS text`,
    );
    expect(text).toBe('اسنان');

    await applySqlFiles(database);
    expect(await names()).toEqual(applied);
  });

  it('runs only the new files, in order', async () => {
    await writeFile(join(folder, '001_a.sql'), 'CREATE TABLE a (id int);');
    await applySqlFiles(database, folder);
    await database.query('INSERT INTO a VALUES (1)');
    await writeFile(join(folder, '003_c.sql'), 'ALTER TABLE b ADD c int;');
    await writeFile(join(folder, '002_b.sql'), 'CREATE TABLE b (id int);');
    await writeFile(join(folder, 'notes.txt'), 'not SQL');
    await applySqlFiles(database, folder);
    expect(await names()).toEqual(['001_a.sql', '002_b.sql', '003_c.sql']);
    expect(await database.query('SELECT id FROM a')).toEqual([{ id: 1 }]);
  });

  it('saves nothing of a file that fails, and runs it again once fixed', async () => {
    const file = join(folder, '001_a.sql');
    await writeFile(file, 'CREATE TABLE a (id int); SELECT wrong;');
    await expect(applySqlFiles(database, folder)).rejects.toThrow(
      'database/001_a.sql failed',
    );
    expect(await exists('a')).toBe(false);
    expect(await names()).toEqual([]);

    await writeFile(file, 'CREATE TABLE a (id int);');
    await applySqlFiles(database, folder);
    expect(await exists('a')).toBe(true);
  });
});
