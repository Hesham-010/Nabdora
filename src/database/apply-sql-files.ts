import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';

/** The same place from `src/` and from `dist/`. */
const FOLDER = join(import.meta.dirname, '../../database');
/** Any number of ours: servers starting together wait for each other on it. */
const LOCK = 7_340_251;

/** The server stops on it at once: trying again gives the same error. */
export class SqlFileError extends Error {}

/**
 * Runs the files of `database/` that this database has not run yet, in the
 * order of their numbers. Each is one transaction with its line in
 * `applied_sql_files`, so a file that fails leaves nothing behind.
 */
export async function applySqlFiles(
  dataSource: DataSource,
  folder = FOLDER,
): Promise<void> {
  const logger = new Logger('Database');
  const runner = dataSource.createQueryRunner();
  try {
    await runner.query('SELECT pg_advisory_lock($1)', [LOCK]);
    await runner.query(
      `CREATE TABLE IF NOT EXISTS applied_sql_files (
         name text PRIMARY KEY,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    const rows = (await runner.query('SELECT name FROM applied_sql_files')) as {
      name: string;
    }[];
    const applied = new Set(rows.map(({ name }) => name));
    const files = (await readdir(folder))
      .filter((name) => name.endsWith('.sql') && !applied.has(name))
      .sort();
    for (const name of files) {
      const sql = await readFile(join(folder, name), 'utf8');
      await runner.startTransaction();
      try {
        await runner.query(sql);
        await runner.query('INSERT INTO applied_sql_files (name) VALUES ($1)', [
          name,
        ]);
        await runner.commitTransaction();
      } catch (cause) {
        await runner.rollbackTransaction();
        throw new SqlFileError(
          `database/${name} failed, nothing of it was saved: ${(cause as Error).message}`,
          { cause },
        );
      }
      logger.log(`Applied database/${name}`);
    }
  } finally {
    // A lost connection has released the lock already.
    await runner.query('SELECT pg_advisory_unlock($1)', [LOCK]).catch(() => {});
    await runner.release();
  }
}
