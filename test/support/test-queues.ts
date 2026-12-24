import { randomUUID } from 'node:crypto';
import { connect } from 'amqplib';
import type { AppConfig } from '../../src/config/app-config.js';
import { QueueService } from '../../src/rabbitmq/queue.service.js';

/**
 * Own queues for one test file, deleted afterwards, and fast retries. Every test
 * that imports `AppModule` needs it: RabbitMQ is the developer's own, and the
 * real queues may hold the emails of a running server.
 */
export class TestQueues extends QueueService {
  protected override readonly prefix = `nabdora.test-${randomUUID()}.`;
  protected override readonly retryDelayMs = 50;
  private readonly used = new Set<string>();

  constructor(url = process.env.RABBITMQ_URL!) {
    super({ RABBITMQ_URL: url } as AppConfig);
  }

  /** The full name, to look inside the queue. */
  nameOf(queue: string): string {
    this.used.add(queue);
    return this.prefix + queue;
  }

  override send(queue: string, data: unknown): Promise<void> {
    this.nameOf(queue);
    return super.send(queue, data);
  }

  override consume<T>(
    queue: string,
    handle: (data: T, lastTry: boolean) => Promise<void>,
  ): Promise<void> {
    this.nameOf(queue);
    return super.consume(queue, handle);
  }

  override async onModuleDestroy(): Promise<void> {
    await super.onModuleDestroy();
    const connection = await connect(process.env.RABBITMQ_URL!);
    const channel = await connection.createChannel();
    for (const queue of this.used) {
      for (const suffix of ['', '.retry', '.failed']) {
        await channel.deleteQueue(this.prefix + queue + suffix);
      }
    }
    await connection.close();
  }
}
