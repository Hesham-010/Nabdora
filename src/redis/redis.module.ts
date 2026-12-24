import { Global, Module } from '@nestjs/common';
import { CacheService } from './cache.service.js';

/** Caching. Any provider can inject `CacheService`. */
@Global()
@Module({
  providers: [CacheService],
  exports: [CacheService],
})
export class RedisModule {}
