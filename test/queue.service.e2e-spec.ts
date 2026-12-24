import { connect } from 'amqplib';
import { freePort } from './support/postgres.js';
import { TestQueues } from './support/test-queues.js';

const RABBITMQ_URL = process.env.RABBITMQ_URL!;

describe('QueueService', () => {
  const [ok, retry, bad] = ['ok', 'retry', 'bad'];
  let queues: TestQueues;

  beforeAll(async () => {
    queues = new TestQueues();
    // send() refuses until the first connection.
    await vi.waitFor(() => queues.send(ok, { id: 1 }), 5000);
  });

  afterAll(() => queues.onModuleDestroy());

  it('keeps messages until a consumer handles them', async () => {
    await queues.send(ok, { id: 2 });
    const handle = vi.fn(async () => {});
    await queues.consume(ok, handle);
    await vi.waitFor(() => expect(handle).toHaveBeenCalledTimes(2), 5000);
    expect(handle.mock.calls).toEqual([
      [{ id: 1 }, false],
      [{ id: 2 }, false],
    ]);
  });

  it('retries a message that failed', async () => {
    const handle = vi
      .fn<(data: unknown) => Promise<void>>()
      .mockRejectedValueOnce(new Error('first try'))
      .mockResolvedValue();
    await queues.consume(retry, handle);
    await queues.send(retry, 'job');
    await vi.waitFor(() => expect(handle).toHaveBeenCalledTimes(2), 5000);
  });

  it('moves a message that always fails to the failed queue', async () => {
    const handle = vi.fn(() => Promise.reject(new Error('always')));
    await queues.consume(bad, handle);
    await queues.send(bad, { id: 7 });

    const connection = await connect(RABBITMQ_URL);
    const channel = await connection.createChannel();
    const failed = await vi.waitFor(async () => {
      const message = await channel.get(`${queues.nameOf(bad)}.failed`);
      if (!message) throw new Error('not there yet');
      return message.content.toString();
    }, 10_000);
    await connection.close();
    expect(JSON.parse(failed)).toEqual({ id: 7 });
    expect(handle).toHaveBeenCalledTimes(11);
    expect(handle).toHaveBeenLastCalledWith({ id: 7 }, true);
    expect(handle).not.toHaveBeenNthCalledWith(10, { id: 7 }, true);
  }, 15_000);

  it('starts without RabbitMQ, and send says the message was not stored', async () => {
    const offline = new TestQueues(`amqp://127.0.0.1:${await freePort()}`);
    await offline.consume(ok, async () => {});
    await expect(offline.send(ok, 'job')).rejects.toThrow('is down or full');
    await offline.onModuleDestroy();
  }, 15_000);
});
