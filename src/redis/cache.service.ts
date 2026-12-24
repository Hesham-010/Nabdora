import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AppConfig } from '../config/app-config.js';

/**
 * Cached values of one clinic. The clinic is part of every key, so one clinic
 * never reads another's value. When Redis is down, values come from their source.
 */
@Injectable()
export class CacheService implements OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly redis: Redis;
  private down = false;

  constructor(config: AppConfig) {
    this.redis = new Redis(config.REDIS_URL, {
      // Other projects may share the same Redis.
      keyPrefix: 'nabdora:',
      // Version 3 needs Redis 6; Redis for Windows is 5.
      protocol: 2,
      // Fail at once when Redis is down, instead of holding the request.
      enableOfflineQueue: false,
      commandTimeout: 1000,
    });
    this.redis.on('error', (error) => {
      // Emitted on every reconnection attempt: log once per outage.
      if (!this.down) this.warn(error);
      this.down = true;
    });
    this.redis.on('ready', () => {
      this.down = false;
      this.logger.log('Connected to Redis');
    });
  }

  /**
   * Returns the cached value, or calls `load` and caches its result for `ttlSeconds`.
   * Values are stored as JSON, so cache plain data only: a `Date` comes back as a string.
   */
  async getOrLoad<T>(
    clinicId: string,
    key: string,
    ttlSeconds: number,
    load: () => Promise<T>,
  ): Promise<T> {
    const cached = await this.attempt(async () => {
      const json = await this.redis.get(`${clinicId}:${key}`);
      return json === null ? undefined : { value: JSON.parse(json) as T };
    });
    if (cached) return cached.value;

    const value = await load();
    // JSON has no undefined, so there is nothing to store.
    if (value !== undefined) {
      await this.attempt(() =>
        this.redis.set(
          `${clinicId}:${key}`,
          JSON.stringify(value),
          'EX',
          ttlSeconds,
        ),
      );
    }
    return value;
  }

  /** Call it after the transaction that changed the value has committed. */
  async delete(clinicId: string, key: string): Promise<void> {
    await this.attempt(() => this.redis.del(`${clinicId}:${key}`));
  }

  onModuleDestroy(): void {
    this.redis.disconnect();
  }

  /** The cache is optional: a failure is logged, never thrown. */
  private async attempt<R>(command: () => Promise<R>): Promise<R | undefined> {
    try {
      return await command();
    } catch (error) {
      if (!this.down) this.warn(error as Error);
      return undefined;
    }
  }

  private warn(error: Error & { code?: string }): void {
    this.logger.warn(
      `Redis failed, working without the cache: ${error.message || error.code}`,
    );
  }
}
