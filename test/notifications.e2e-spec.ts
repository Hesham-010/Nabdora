import { PasswordHasher } from '@nestjs/authentication';
import { InMemoryMailTransport, MailTransport } from '@nestjs/mail';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module.js';
import { DeliveryError } from '../src/notifications/channels/notification-channel.js';
import { PushChannel } from '../src/notifications/channels/push.channel.js';
import { SMS_SENDER } from '../src/notifications/channels/sms-sender.js';
import { PushDevicesRepository } from '../src/notifications/push-devices.repository.js';
import { QueueService } from '../src/rabbitmq/queue.service.js';
import { setupApp } from '../src/setup-app.js';
import { UsersService } from '../src/users/services/users.service.js';
import { TestQueues } from './support/test-queues.js';

const PASSWORD = 'a good password';
const PHONE = '+201099999999';
const BASE = '/dashboard/platform/notifications';

/** The real push channel, with Firebase replaced. */
class FakePush extends PushChannel {
  override readonly provider = 'fake';
  readonly sent: string[] = [];
  override async send(token: string): Promise<void> {
    this.sent.push(token);
  }
}

describe('Notifications (e2e)', () => {
  let app: NestExpressApplication;
  let dataSource: DataSource;
  let push: FakePush;
  let token: string;
  const mailbox = new InMemoryMailTransport();
  const sms = {
    name: 'fake',
    send: vi.fn<(phone: string, text: string) => Promise<void>>(async () => {}),
  };

  const http = () => request(app.getHttpServer());
  const as = (
    bearer: string,
    method: 'get' | 'post' | 'patch' | 'put',
    path: string,
  ) => http()[method](path).set('Authorization', `Bearer ${bearer}`);
  const signIn = async (phone: string, password: string) =>
    (
      await http()
        .post('/dashboard/auth/sign-in')
        .send({ phone, password })
        .expect(200)
    ).body.data.accessToken as string;
  const firstSignIn = async (phone: string, temporary: string) => {
    const bearer = await signIn(phone, temporary);
    await as(bearer, 'patch', '/dashboard/auth/password')
      .send({ currentPassword: temporary, newPassword: PASSWORD })
      .expect(204);
    return bearer;
  };
  const deliveries = async (query = '') =>
    (await as(token, 'get', `${BASE}/deliveries${query}`).expect(200)).body;
  const change = (body: object) =>
    as(token, 'patch', `${BASE}/settings`).send(body);

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PasswordHasher)
      .useValue(new PasswordHasher({ logN: 10 }))
      .overrideProvider(QueueService)
      .useFactory({ factory: () => new TestQueues() })
      .overrideProvider(MailTransport)
      .useValue(mailbox)
      .overrideProvider(SMS_SENDER)
      .useValue(sms)
      .overrideProvider(PushChannel)
      .useFactory({
        inject: [PushDevicesRepository],
        factory: (devices: PushDevicesRepository) =>
          (push = new FakePush(devices, {} as never)),
      })
      .compile();
    app = module.createNestApplication<NestExpressApplication>();
    setupApp(app);
    await app.init();
    dataSource = app.get(DataSource);
    // The database is shared with the other test files.
    await dataSource.query('DELETE FROM notification_settings');
    const { temporaryPassword } = await app
      .get(UsersService)
      .saveSuperAdmin(dataSource.manager, PHONE, 'Admin');
    token = await firstSignIn(PHONE, temporaryPassword);
  });
  afterAll(() => app.close());

  it('shows the switches, and starts with the paid channel off', async () => {
    const { body } = await as(token, 'get', `${BASE}/settings`).expect(200);
    expect(body.data.channels).toEqual([
      { channel: 'email', enabled: true, provider: 'log' },
      { channel: 'sms', enabled: false, provider: 'fake' },
      { channel: 'push', enabled: true, provider: 'fake' },
    ]);
    expect(body.data.types).toContainEqual({
      type: 'passwordReset',
      required: true,
      channels: [{ channel: 'email', enabled: true }],
    });
  });

  it('keeps a change, and protects the essential messages', async () => {
    const { body } = await change({ channel: 'sms', enabled: true }).expect(
      200,
    );
    expect(body.data.channels[1]).toMatchObject({ enabled: true });
    await change({ channel: 'sms', enabled: false }).expect(200);
    const { body: after } = await as(token, 'get', `${BASE}/settings`);
    expect(after.data.channels[1]).toMatchObject({ enabled: false });

    for (const [type, channel, code] of [
      ['passwordReset', 'email', 'NOTIFICATION_REQUIRED'],
      ['passwordReset', 'sms', 'NOTIFICATION_CHANNEL_NOT_SUPPORTED'],
    ]) {
      const refused = await change({ type, channel, enabled: false });
      expect(refused.body.code).toBe(code);
    }
    await change({ type: 'nothing', channel: 'fax', enabled: 1 }).expect(400);
  });

  it('sends a test on each channel through the queue, and logs it without the address', async () => {
    const test = (body: object) => as(token, 'post', `${BASE}/test`).send(body);
    await test({ channel: 'email', email: 'admin@example.com' }).expect(204);
    await test({ channel: 'sms', phone: '01012345678' }).expect(204);
    await vi.waitFor(() => {
      mailbox.assertSent({ to: 'admin@example.com' });
      expect(sms.send).toHaveBeenCalledExactlyOnceWith(
        '+201012345678',
        expect.stringContaining('تجريبية'),
      );
    }, 5000);

    const none = await test({ channel: 'push' }).expect(409);
    expect(none.body.code).toBe('NOTIFICATION_NOT_SENT');
    await as(token, 'put', '/dashboard/notifications/push-device')
      .send({ token: 'device-1' })
      .expect(204);
    await test({ channel: 'push' }).expect(204);
    await vi.waitFor(() => expect(push.sent).toEqual(['device-1']), 5000);

    const page = await vi.waitFor(async () => {
      const found = await deliveries('?type=test&status=sent');
      expect(found.meta.total).toBe(3);
      return found;
    }, 5000);
    expect(page.data[0]).toMatchObject({ channel: 'push', attempts: 1 });
    expect(JSON.stringify(page)).not.toMatch(/admin@|1012345678|device-1/);
    expect((await deliveries('?type=test&channel=sms')).meta.total).toBe(1);

    await test({ channel: 'sms' }).expect(400);
  });

  it('retries an SMS the company surely refused, and no other', async () => {
    const status = (id: string) =>
      vi.waitFor(async () => {
        const [row] = await dataSource.query(
          `SELECT status, attempts, error_code FROM notification_deliveries
           WHERE channel = 'sms' ORDER BY created_at DESC LIMIT 1`,
        );
        expect(row).toMatchObject(JSON.parse(id));
      }, 5000);
    const send = () =>
      as(token, 'post', `${BASE}/test`)
        .send({ channel: 'sms', phone: '01012345679' })
        .expect(204);
    sms.send.mockRejectedValueOnce(new DeliveryError('BUSY', false));
    await send();
    await status('{"status":"sent","attempts":2,"error_code":null}');
    sms.send.mockRejectedValueOnce(new Error('timeout'));
    await send();
    await status('{"status":"failed","attempts":1,"error_code":"unknown"}');
  });

  it('gives a device to the last account that used it, until it signs out', async () => {
    const devices = () =>
      dataSource.query(
        `SELECT session_id FROM push_devices WHERE token = 'shared'`,
      );
    const register = (bearer: string) =>
      as(bearer, 'put', '/dashboard/notifications/push-device')
        .send({ token: 'shared' })
        .expect(204);
    await register(token);
    const [before] = await devices();
    const other = await signIn(PHONE, PASSWORD);
    await register(other);
    await register(other);
    const rows = await devices();
    expect(rows).toHaveLength(1);
    expect(rows[0].session_id).not.toBe(before.session_id);

    await dataSource.query('DELETE FROM sessions WHERE id = $1', [
      rows[0].session_id,
    ]);
    expect(await devices()).toHaveLength(0);
  });

  it('sends the account emails even when the super admin switches email off', async () => {
    await change({ channel: 'email', enabled: false }).expect(200);
    const email = 'switched-off@example.com';
    const signUp = await http()
      .post('/website/auth/sign-up')
      .send({ name: 'مريض', email, password: PASSWORD })
      .expect(201);
    const link = await vi.waitFor(
      () => mailbox.assertSent({ to: email }).link('/verify-email'),
      5000,
    );
    await change({ channel: 'email', enabled: true }).expect(200);

    const register = () =>
      as(
        signUp.body.data.accessToken,
        'put',
        '/website/notifications/push-device',
      ).send({ token: 'website-1' });
    // Not confirmed yet, so this device gets no push.
    await register().expect(403);
    await http()
      .post('/website/auth/email/verify')
      .send({ token: link.searchParams.get('token') })
      .expect(204);
    await register().expect(204);
  });

  it('is closed to a clinic owner', async () => {
    const phone = '+201088888888';
    const { body } = await as(token, 'post', '/dashboard/platform/clinics')
      .send({ nameAr: 'عيادة', owner: { nameAr: 'مالك', phone } })
      .expect(201);
    const owner = await firstSignIn(phone, body.data.owner.temporaryPassword);
    await as(owner, 'get', `${BASE}/settings`).expect(403);
    await as(owner, 'get', `${BASE}/deliveries`).expect(403);
    await as(owner, 'patch', `${BASE}/settings`)
      .send({ channel: 'sms', enabled: true })
      .expect(403);
    await as(owner, 'post', `${BASE}/test`)
      .send({ channel: 'sms', phone: '01012345678' })
      .expect(403);
  });
});
