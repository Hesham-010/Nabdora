import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  type AmqpConnectionManager,
  type Channel,
  type ChannelWrapper,
  type CreateChannelOpts,
  connect,
} from 'amqp-connection-manager';
import { AppConfig } from '../config/app-config.js';

const ANSWER_TIMEOUT_MS = 5000;
const RETRIES = 10;
/** Messages one consumer handles at the same time. */
const PREFETCH = 10;

/** RabbitMQ can stay connected without answering, such as when its disk is full. */
function answered<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error('RabbitMQ did not answer')),
      ANSWER_TIMEOUT_MS,
    );
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Sends jobs to RabbitMQ and handles them in the background. The server starts
 * without RabbitMQ and reconnects by itself.
 */
@Injectable()
export class QueueService implements OnModuleDestroy {
  private readonly logger = new Logger(QueueService.name);
  private readonly connection: AmqpConnectionManager;
  private readonly sender: ChannelWrapper;
  // Other projects may share the same RabbitMQ.
  protected readonly prefix: string = 'nabdora.';
  // shortcut: one wait for every queue and retry, use growing waits when a job must outlive an outage of over 10 minutes
  protected readonly retryDelayMs: number = 60_000;
  private readonly declared = new Map<string, Promise<void>>();
  private down = false;
  private blocked = false;

  constructor(config: AppConfig) {
    this.connection = connect(config.RABBITMQ_URL);
    this.connection.on('connect', () => {
      this.down = false;
      this.blocked = false;
      this.logger.log('Connected to RabbitMQ');
    });
    this.connection.on('blocked', ({ reason }) => {
      this.blocked = true;
      this.logger.error(`RabbitMQ refuses new messages: ${reason}`);
    });
    this.connection.on('unblocked', () => {
      this.blocked = false;
      this.logger.log('RabbitMQ takes messages again');
    });
    this.connection.on('connectFailed', ({ err }) => this.disconnected(err));
    this.connection.on('disconnect', ({ err }) => this.disconnected(err));
    this.sender = this.openChannel({ json: true });
  }

  /**
   * Resolves once RabbitMQ has stored the message on disk. Throws at once when
   * RabbitMQ is down, and after 5 seconds when it does not answer. `data` is sent as JSON.
   */
  async send(queue: string, data: unknown): Promise<void> {
    const name = this.prefix + queue;
    if (this.blocked || !this.connection.isConnected()) {
      throw new Error(
        `RabbitMQ is down or full, no message was sent to ${name}`,
      );
    }
    let declared = this.declared.get(name);
    if (!declared) {
      // Also runs again after every reconnection.
      declared = this.sender.addSetup((channel: Channel) =>
        this.declareQueue(channel, name),
      );
      this.declared.set(name, declared);
      declared.catch(() => this.declared.delete(name));
    }
    try {
      await answered(declared);
      await this.sender.sendToQueue(name, data, { persistent: true });
    } catch (cause) {
      throw new Error(`RabbitMQ did not accept a message for ${name}`, {
        cause,
      });
    }
  }

  /**
   * Calls `handle` for every message; call it once per queue, in `onModuleInit`.
   * When `handle` throws, the message is retried every minute, 10 times, then
   * kept in `<name>.failed`. `lastTry` is true when no retry is left.
   * A message can arrive twice, so handling it again must do no harm.
   */
  async consume<T>(
    queue: string,
    handle: (data: T, lastTry: boolean) => Promise<void>,
  ): Promise<void> {
    const name = this.prefix + queue;
    const channel = this.openChannel({
      setup: (c: Channel) => this.declareQueue(c, name),
    });
    await channel.consume(
      name,
      (message) => {
        const retries = Number(message.properties.headers?.retries ?? 0);
        const lastTry = retries >= RETRIES;
        // Inside an async function, so a message that is not JSON is a failure too.
        const handled = (async () =>
          handle(JSON.parse(message.content.toString()) as T, lastTry))();
        void handled
          .catch(async (error: unknown) => {
            const next = lastTry ? 'failed' : 'retry';
            this.logger.error(
              `A message of ${name} failed, moved to ${name}.${next}`,
              error instanceof Error ? error.stack : undefined,
            );
            await channel.sendToQueue(`${name}.${next}`, message.content, {
              persistent: true,
              headers: { retries: retries + 1 },
            });
          })
          .then(
            () => channel.ack(message),
            // It could not be moved: RabbitMQ gives it to a consumer again.
            () => channel.nack(message, false, true),
          );
      },
      { prefetch: PREFETCH },
    );
  }

  async onModuleDestroy(): Promise<void> {
    // Not waiting longer: what was not acknowledged is delivered again.
    await answered(this.connection.close()).catch(() => {});
  }

  /**
   * Creates the queue, `<name>.retry` where a failed message waits before it
   * returns to the queue, and `<name>.failed` for one that failed every retry.
   */
  private async declareQueue(channel: Channel, name: string): Promise<void> {
    await channel.assertQueue(`${name}.failed`, { durable: true });
    await channel.assertQueue(`${name}.retry`, {
      durable: true,
      messageTtl: this.retryDelayMs,
      deadLetterExchange: '',
      deadLetterRoutingKey: name,
    });
    await channel.assertQueue(name, {
      durable: true,
      deadLetterExchange: '',
      deadLetterRoutingKey: `${name}.failed`,
      // Moves a message that stops the server each time out of the way.
      arguments: { 'x-queue-type': 'quorum', 'x-delivery-limit': RETRIES },
    });
  }

  private openChannel(options: CreateChannelOpts): ChannelWrapper {
    const channel = this.connection.createChannel({
      publishTimeout: ANSWER_TIMEOUT_MS,
      ...options,
    });
    // Without a listener, an 'error' event stops the server.
    channel.on('error', (error) =>
      this.logger.error('RabbitMQ channel failed', (error as Error).stack),
    );
    return channel;
  }

  /** Runs on every reconnection attempt: logs once per outage. */
  private disconnected(error?: Error & { code?: number | string }): void {
    if (!this.down) {
      this.logger.warn(
        `RabbitMQ is not connected, retrying: ${error?.message || error?.code}`,
      );
    }
    this.down = true;
  }
}
