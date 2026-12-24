import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import type { AppConfig } from '../src/config/app-config.js';
import { CacheService } from '../src/redis/cache.service.js';
import { freePort } from './support/postgres.js';

describe('CacheService', () => {
  let port: number;
  let server: ChildProcess;
  let cache: CacheService;

  const startRedis = () => {
    server = spawn(
      'redis-server',
      ['--port', `${port}`, '--bind', '127.0.0.1', '--save', ''],
      { cwd: tmpdir(), stdio: 'ignore' },
    );
  };
  const stopRedis = async () => {
    server.kill();
    await once(server, 'exit');
  };
  const cached = () =>
    vi.waitFor(
      async () => {
        await cache.getOrLoad('a', 'probe', 60, async () => 'stored');
        const load = vi.fn(async () => 'loaded');
        expect(await cache.getOrLoad('a', 'probe', 60, load)).toBe('stored');
      },
      { timeout: 10_000, interval: 100 },
    );

  beforeAll(async () => {
    port = await freePort();
    startRedis();
    cache = new CacheService({
      REDIS_URL: `redis://127.0.0.1:${port}`,
    } as AppConfig);
    await cached();
  });

  afterAll(async () => {
    cache.onModuleDestroy();
    await stopRedis();
  });

  it('loads once, null included, until deleted', async () => {
    const load = vi.fn(async () => null);
    await cache.getOrLoad('a', 'x', 60, load);
    expect(await cache.getOrLoad('a', 'x', 60, load)).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);

    await cache.delete('a', 'x');
    await cache.getOrLoad('a', 'x', 60, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('never gives or deletes the value of another clinic', async () => {
    await cache.getOrLoad('a', 'services', 60, async () => 'of a');
    const ofB = () => cache.getOrLoad('b', 'services', 60, async () => 'of b');
    expect(await ofB()).toBe('of b');
    await cache.delete('b', 'services');
    expect(
      await cache.getOrLoad('a', 'services', 60, async () => 'reloaded'),
    ).toBe('of a');
  });

  it('expires', async () => {
    await cache.getOrLoad('a', 'short', 1, async () => 'old');
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(await cache.getOrLoad('a', 'short', 60, async () => 'new')).toBe(
      'new',
    );
  });

  it('passes on the error of the source and does not cache it', async () => {
    const fail = () => Promise.reject(new Error('database'));
    await expect(cache.getOrLoad('a', 'e', 60, fail)).rejects.toThrow(
      'database',
    );
    expect(await cache.getOrLoad('a', 'e', 60, async () => 1)).toBe(1);
  });

  it('works without Redis, and uses it again when it returns', async () => {
    await stopRedis();
    const load = vi.fn(async () => 'from the source');
    const started = Date.now();
    await cache.getOrLoad('a', 'down', 60, load);
    expect(await cache.getOrLoad('a', 'down', 60, load)).toBe(
      'from the source',
    );
    await cache.delete('a', 'down');
    expect(load).toHaveBeenCalledTimes(2);
    expect(Date.now() - started).toBeLessThan(500);

    startRedis();
    await cached();
  }, 15_000);
});
