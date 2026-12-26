import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DataSource } from 'typeorm';

const root = join(import.meta.dirname, '../..');

/**
 * Starts a temporary PostgreSQL for the e2e tests and deletes it afterwards.
 * Never uses the database in `.env`. Needs PostgreSQL's `initdb` and `pg_ctl` in PATH.
 */
export default async function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'nabdora-test-'));
  const data = join(dir, 'data');
  const port = await freePort();
  // stdio 'ignore': on Windows the server would keep an inherited pipe open.
  const run = (command: string, ...args: string[]) =>
    execFileSync(command, args, { stdio: 'ignore' });

  run(
    'initdb',
    '-D',
    data,
    '-U',
    'postgres',
    '-A',
    'trust',
    '-E',
    'UTF8',
    '--no-locale',
    '--no-sync',
  );
  run(
    'pg_ctl',
    '-D',
    data,
    '-w',
    '-l',
    join(dir, 'log'),
    '-o',
    `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off`,
    'start',
  );

  // The process environment wins over .env.
  const url = `postgres://postgres@127.0.0.1:${port}/postgres`;
  process.env.DATABASE_URL = url;

  const client = await new DataSource({ type: 'postgres', url }).initialize();
  for (const file of [
    '001_search_normalize.sql',
    '002_auth.sql',
    '003_notifications.sql',
    '004_patient_language.sql',
    '005_files.sql',
  ]) {
    await client.query(readFileSync(join(root, 'database', file), 'utf8'));
  }
  await client.destroy();

  return () => {
    run('pg_ctl', '-D', data, '-m', 'immediate', '-w', 'stop');
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  };
}

export const freePort = () =>
  new Promise<number>((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
