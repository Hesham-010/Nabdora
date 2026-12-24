import 'reflect-metadata';
import { createVerify, generateKeyPairSync } from 'node:crypto';
import type { AppConfig } from '../../config/app-config.js';
import type { PushDevicesRepository } from '../push-devices.repository.js';
import { PushChannel } from './push.channel.js';

const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const FIREBASE_SERVICE_ACCOUNT = {
  projectId: 'demo',
  clientEmail: 'push@demo.iam.gserviceaccount.com',
  privateKey: keys.privateKey.export({
    type: 'pkcs8',
    format: 'pem',
  }) as string,
};
const content = {
  text: {
    ar: { title: 'عنوان', body: 'نص' },
    en: { title: 'Title', body: 'Text' },
  },
};

describe('PushChannel', () => {
  const deleteToken = vi.fn(async () => {});
  const fetched = vi.fn<typeof fetch>();
  let answer: () => Response;
  let channel: PushChannel;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetched);
    answer = () => Response.json({ name: 'projects/demo/messages/1' });
    fetched.mockImplementation(async (url) =>
      String(url).includes('oauth2')
        ? Response.json({ access_token: 'google-token', expires_in: 3600 })
        : answer(),
    );
    channel = new PushChannel(
      { deleteToken } as unknown as PushDevicesRepository,
      { FIREBASE_SERVICE_ACCOUNT } as AppConfig,
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  const refusal = (status: number, errorCode: string) => () =>
    Response.json({ error: { details: [{}, { errorCode }] } }, { status });

  it('signs in to Google once, then sends to the device', async () => {
    await channel.send('device-1', content);
    await channel.send('device-2', content);
    expect(fetched).toHaveBeenCalledTimes(3);

    const form = fetched.mock.calls[0][1]!.body as URLSearchParams;
    const [head, claims, signature] = form.get('assertion')!.split('.');
    expect(
      createVerify('RSA-SHA256')
        .update(`${head}.${claims}`)
        .verify(keys.publicKey, signature, 'base64url'),
    ).toBe(true);

    const [url, init] = fetched.mock.calls[1];
    expect(url).toBe(
      'https://fcm.googleapis.com/v1/projects/demo/messages:send',
    );
    expect(init!.headers).toMatchObject({
      Authorization: 'Bearer google-token',
    });
    expect(JSON.parse(init!.body as string)).toEqual({
      message: {
        token: 'device-1',
        notification: { title: 'عنوان | Title', body: 'نص\nText' },
      },
    });
  });

  it('forgets a device that removed the app', async () => {
    answer = refusal(404, 'UNREGISTERED');
    await expect(channel.send('gone', content)).rejects.toMatchObject({
      code: 'UNREGISTERED',
      permanent: true,
    });
    expect(deleteToken).toHaveBeenCalledWith('gone');
  });

  it('lets the queue try again when Firebase is busy or does not answer', async () => {
    answer = refusal(503, 'UNAVAILABLE');
    await expect(channel.send('d', content)).rejects.toMatchObject({
      code: 'UNAVAILABLE',
      permanent: false,
    });
    answer = () => {
      throw new TypeError('network');
    };
    await expect(channel.send('d', content)).rejects.toMatchObject({
      code: 'NO_ANSWER',
      permanent: false,
    });
    expect(deleteToken).not.toHaveBeenCalled();
  });
});
