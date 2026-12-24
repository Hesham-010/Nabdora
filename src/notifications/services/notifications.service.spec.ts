import 'reflect-metadata';
import type { AppConfig } from '../../config/app-config.js';
import type { QueueService } from '../../rabbitmq/queue.service.js';
import {
  DeliveryError,
  type NotificationChannel,
} from '../channels/notification-channel.js';
import type { DeliveryStatus } from '../notification.entities.js';
import type { NotificationsRepository } from '../notifications.repository.js';
import type { PushDevicesRepository } from '../push-devices.repository.js';
import { MessageSeal } from './message-seal.js';
import type { NotificationSettingsService } from './notification-settings.service.js';
import { NotificationsService } from './notifications.service.js';

const reset = {
  type: 'passwordReset' as const,
  to: { email: 'patient@example.com' },
  url: 'http://localhost:3001/reset-password?token=secret-token',
  expiresAt: new Date(Date.now() + 60_000),
};

async function setup({
  repeatable = true,
  provider = 'fake' as string | null,
} = {}) {
  const channel = {
    name: 'email' as const,
    provider,
    repeatable,
    addressesOf: ({ email }: { email?: string }) => (email ? [email] : []),
    send: vi.fn<NotificationChannel['send']>(async () => {}),
  };
  let handle!: (sealed: string, lastTry?: boolean) => Promise<void>;
  const queue = {
    send: vi.fn<(queue: string, sealed: string) => Promise<void>>(
      async () => {},
    ),
    consume: async (
      _: string,
      h: (sealed: string, lastTry: boolean) => Promise<void>,
    ) => {
      handle = async (sealed, lastTry = false) => h(sealed, lastTry);
    },
  };
  // One delivery, which behaves as its row does.
  const row = {
    status: 'queued' as DeliveryStatus,
    code: null as string | null,
  };
  const repository = {
    insertDelivery: vi.fn(async () => 'delivery-1'),
    claim: async (_: string, from: DeliveryStatus[]) => {
      if (!from.includes(row.status)) return false;
      row.status = 'sending';
      return true;
    },
    setStatus: vi.fn(
      async (_: string, status: DeliveryStatus, code: string | null = null) => {
        Object.assign(row, { status, code });
      },
    ),
  };
  const isOn = vi.fn(async () => true);
  const service = new NotificationsService(
    [channel],
    { isOn } as unknown as NotificationSettingsService,
    repository as unknown as NotificationsRepository,
    {} as PushDevicesRepository,
    queue as unknown as QueueService,
    new MessageSeal({ JWT_SECRET: 'x'.repeat(32) } as AppConfig),
  );
  await service.onModuleInit();
  const sealed = () => queue.send.mock.calls[0][1];
  return { service, channel, queue, repository, row, isOn, handle, sealed };
}

describe('NotificationsService', () => {
  it('queues the message encrypted, and the consumer sends it in Arabic when the language is unknown', async () => {
    const { service, channel, row, handle, sealed } = await setup();
    expect(await service.send(reset)).toBe(true);
    const plain = Buffer.from(sealed(), 'base64').toString('latin1') + sealed();
    expect(plain).not.toMatch(/secret-token|patient@/);
    expect(channel.send).not.toHaveBeenCalled();

    await handle(sealed());
    const [address, content] = channel.send.mock.calls[0];
    expect(address).toBe('patient@example.com');
    expect(content).toMatchObject({
      url: reset.url,
      lang: 'ar',
      title: 'استعادة كلمة المرور',
    });
    expect(row.status).toBe('sent');
  });

  it('sends in the language of the reader', async () => {
    const { service, channel, handle, sealed } = await setup();
    await service.send({ ...reset, to: { ...reset.to, lang: 'en' } });
    await handle(sealed());
    expect(channel.send.mock.calls[0][1]).toMatchObject({
      lang: 'en',
      title: 'Reset your password',
    });
  });

  it('refuses a message that was changed', async () => {
    const { service, channel, handle, sealed } = await setup();
    await service.send(reset);
    const bytes = Buffer.from(sealed(), 'base64');
    bytes[bytes.length - 1] ^= 1;
    await expect(handle(bytes.toString('base64'))).rejects.toThrow();
    expect(channel.send).not.toHaveBeenCalled();
  });

  it('sends one message when it arrives twice', async () => {
    const { service, channel, handle, sealed } = await setup();
    await service.send(reset);
    await handle(sealed());
    await handle(sealed());
    expect(channel.send).toHaveBeenCalledTimes(1);
  });

  it('sends directly when the queue is down, and once only if the queue kept a copy', async () => {
    const { service, channel, queue, handle, sealed } = await setup();
    queue.send.mockRejectedValue(new Error('no answer'));
    expect(await service.send(reset)).toBe(true);
    await handle(sealed());
    expect(channel.send).toHaveBeenCalledTimes(1);
  });

  it('answers false, without throwing, when nothing could be sent', async () => {
    const { service, channel, queue, row, repository } = await setup();
    queue.send.mockRejectedValue(new Error('down'));
    channel.send.mockRejectedValue(new DeliveryError('421', false));
    expect(await service.send(reset)).toBe(false);
    expect(row).toEqual({ status: 'failed', code: '421' });

    repository.insertDelivery.mockRejectedValue(new Error('database down'));
    expect(await service.send(reset)).toBe(false);
  });

  it('sends nothing without an address, a provider or the switch', async () => {
    const { service, isOn, queue } = await setup();
    expect(await service.send({ ...reset, to: {} })).toBe(false);
    isOn.mockResolvedValue(false);
    expect(await service.send(reset)).toBe(false);
    expect(queue.send).not.toHaveBeenCalled();

    const bare = await setup({ provider: null });
    expect(await bare.service.send(reset)).toBe(false);
  });

  it('drops what expired, and what was switched off while it waited', async () => {
    const late = await setup();
    await late.service.send({ ...reset, expiresAt: new Date(Date.now() - 1) });
    await late.handle(late.sealed());
    expect(late.row.status).toBe('expired');

    const off = await setup();
    await off.service.send(reset);
    off.isOn.mockResolvedValue(false);
    await off.handle(off.sealed());
    expect(off.row.status).toBe('cancelled');
    expect(late.channel.send).not.toHaveBeenCalled();
    expect(off.channel.send).not.toHaveBeenCalled();
  });

  it('retries a passing failure only, without the address in the error', async () => {
    const { service, channel, row, handle, sealed } = await setup();
    await service.send(reset);
    channel.send.mockRejectedValue(new Error(`refused ${reset.to.email}`));
    const error = (await handle(sealed()).catch((e: Error) => e)) as Error;
    expect(error.stack).not.toContain(reset.to.email);
    expect(row.status).toBe('retrying');
    await expect(handle(sealed(), true)).rejects.toThrow('code unknown');
    expect(row.status).toBe('failed');

    channel.send.mockRejectedValue(new DeliveryError('550', true));
    await expect(handle(sealed())).resolves.toBeUndefined();
    expect(row).toEqual({ status: 'failed', code: '550' });
  });

  describe('a channel whose copies cost money', () => {
    it('never sends again what may have gone out', async () => {
      const { service, channel, row, repository, handle, sealed } = await setup(
        {
          repeatable: false,
        },
      );
      await service.send(reset);
      // Sent, but the database went down before it was noted.
      repository.setStatus.mockRejectedValueOnce(new Error('database down'));
      await expect(handle(sealed())).rejects.toThrow('database down');
      expect(row.status).toBe('sending');
      await handle(sealed());
      expect(channel.send).toHaveBeenCalledTimes(1);
    });

    it('takes an unknown failure as final, and retries a sure one', async () => {
      const { service, channel, row, handle, sealed } = await setup({
        repeatable: false,
      });
      await service.send(reset);
      channel.send.mockRejectedValueOnce(new DeliveryError('BUSY', false));
      await expect(handle(sealed())).rejects.toThrow('BUSY');
      channel.send.mockRejectedValueOnce(new Error('timeout'));
      await handle(sealed());
      expect(row.status).toBe('failed');
      await handle(sealed());
      expect(channel.send).toHaveBeenCalledTimes(2);
    });
  });
});
