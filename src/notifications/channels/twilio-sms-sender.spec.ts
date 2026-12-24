import 'reflect-metadata';
import type { AppConfig } from '../../config/app-config.js';
import { SmsChannel } from './sms.channel.js';
import { TwilioSmsSender } from './twilio-sms-sender.js';

const settings = {
  TWILIO_ACCOUNT_SID: `AC${'0'.repeat(32)}`,
  TWILIO_AUTH_TOKEN: 'secret',
  TWILIO_FROM: 'Nabdora',
} as AppConfig;
const content = {
  text: {
    ar: { title: 'عنوان', body: 'نص' },
    en: { title: 'Title', body: 'Text' },
  },
};

describe('TwilioSmsSender', () => {
  const fetched = vi.fn<typeof fetch>();
  const channel = new SmsChannel(TwilioSmsSender.fromConfig(settings));

  beforeEach(() => {
    fetched.mockReset();
    vi.stubGlobal('fetch', fetched);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is not set up until every setting is there', () => {
    const missing = { ...settings, TWILIO_AUTH_TOKEN: undefined };
    const sender = TwilioSmsSender.fromConfig(missing as AppConfig);
    expect(new SmsChannel(sender).provider).toBeNull();
    expect(channel.provider).toBe('twilio');
  });

  it('sends one SMS in both languages', async () => {
    fetched.mockResolvedValue(Response.json({ sid: 'SM1' }, { status: 201 }));
    await channel.send('+201012345678', content);
    const [url, init] = fetched.mock.calls[0];
    expect(url).toBe(
      `https://api.twilio.com/2010-04-01/Accounts/${settings.TWILIO_ACCOUNT_SID}/Messages.json`,
    );
    expect(init!.headers).toEqual({
      Authorization: `Basic ${btoa(`${settings.TWILIO_ACCOUNT_SID}:secret`)}`,
    });
    expect(Object.fromEntries(init!.body as URLSearchParams)).toEqual({
      To: '+201012345678',
      From: 'Nabdora',
      Body: 'نص\nText',
    });
  });

  const refused = (status: number, code?: number) => () =>
    Promise.resolve(Response.json({ code, message: '+2010' }, { status }));
  const broken = (code?: string) => () =>
    Promise.reject(new TypeError('fetch failed', { cause: { code } }));

  it.each([
    ['too many requests', refused(429, 20429), '20429', false],
    ['wrong keys', refused(401, 20003), '20003', false],
    ['no connection', broken('ECONNREFUSED'), 'NO_CONNECTION', false],
    ['a wrong number', refused(400, 21211), '21211', true],
    // Twilio may have taken these: a retry could pay twice.
    ['a server error', refused(500), '500', true],
    ['a lost answer', broken('ECONNRESET'), 'NO_ANSWER', true],
  ])(
    'decides whether to try again after %s',
    async (_, answer, code, permanent) => {
      fetched.mockImplementation(answer);
      await expect(
        channel.send('+201012345678', content),
      ).rejects.toMatchObject({
        code,
        permanent,
      });
    },
  );
});
