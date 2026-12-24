import 'reflect-metadata';
import { type Mailer, MailError } from '@nestjs/mail';
import type { AppConfig } from '../../config/app-config.js';
import type { QueueService } from '../../rabbitmq/queue.service.js';
import { LinkEmails } from './link-emails.js';

const email = {
  kind: 'reset' as const,
  to: 'patient@example.com',
  url: 'http://localhost:3001/reset-password?token=secret-token',
  expiresAt: Date.now() + 60_000,
};

async function setup() {
  let handle!: (sealed: string) => Promise<void>;
  const queue = {
    send: vi.fn<(queue: string, sealed: string) => Promise<void>>(
      async () => {},
    ),
    // Async, as QueueService calls it.
    consume: async (_: string, h: typeof handle) => {
      handle = async (sealed) => h(sealed);
    },
  };
  const mail = vi.fn<(message: { to: string }) => Promise<void>>(
    async () => {},
  );
  const emails = new LinkEmails(
    queue as unknown as QueueService,
    { send: mail } as unknown as Mailer,
    { JWT_SECRET: 'x'.repeat(32) } as AppConfig,
  );
  await emails.onModuleInit();
  return { emails, queue, mail, handle };
}

describe('LinkEmails', () => {
  it('queues the email encrypted, and the consumer sends it', async () => {
    const { emails, queue, mail, handle } = await setup();
    await emails.send(email);
    const sealed = queue.send.mock.calls[0][1];
    const plain = Buffer.from(sealed, 'base64').toString('latin1') + sealed;
    expect(plain).not.toMatch(/secret-token|patient@/);
    expect(mail).not.toHaveBeenCalled();

    await handle(sealed);
    expect(mail.mock.calls[0][0].to).toBe(email.to);
  });

  it('refuses a message that was changed', async () => {
    const { emails, queue, mail, handle } = await setup();
    await emails.send(email);
    const bytes = Buffer.from(queue.send.mock.calls[0][1], 'base64');
    bytes[bytes.length - 1] ^= 1;
    await expect(handle(bytes.toString('base64'))).rejects.toThrow();
    expect(mail).not.toHaveBeenCalled();
  });

  it('sends directly when the queue is down', async () => {
    const { emails, queue, mail } = await setup();
    queue.send.mockRejectedValue(new Error('down'));
    await emails.send(email);
    expect(mail).toHaveBeenCalledTimes(1);
  });

  it('does not send an expired link', async () => {
    const { emails, queue, mail, handle } = await setup();
    await emails.send({ ...email, expiresAt: Date.now() - 1 });
    await handle(queue.send.mock.calls[0][1]);
    expect(mail).not.toHaveBeenCalled();
  });

  it('retries a passing failure only, without the address in the error', async () => {
    const { emails, queue, mail, handle } = await setup();
    await emails.send(email);
    const sealed = queue.send.mock.calls[0][1];
    const failure = (permanent: boolean) =>
      new MailError(`refused ${email.to}`, { permanent, code: 450 });

    mail.mockRejectedValueOnce(failure(false));
    const error = await handle(sealed).catch((e: Error) => e);
    expect((error as Error).message).toContain('450');
    expect((error as Error).stack).not.toContain(email.to);

    mail.mockRejectedValueOnce(failure(true));
    await expect(handle(sealed)).resolves.toBeUndefined();
  });
});
