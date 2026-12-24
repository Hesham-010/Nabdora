import { Global, Module } from '@nestjs/common';
import { QueueService } from './queue.service.js';

/** Background jobs. Any provider can inject `QueueService`. */
@Global()
@Module({
  providers: [QueueService],
  exports: [QueueService],
})
export class RabbitMqModule {}
