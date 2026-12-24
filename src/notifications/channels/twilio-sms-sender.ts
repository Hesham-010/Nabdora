import type { AppConfig } from '../../config/app-config.js';
import { DeliveryError } from './notification-channel.js';
import type { SmsSender } from './sms-sender.js';

const TIMEOUT_MS = 10_000;
/** The request never reached Twilio. */
const NOT_CONNECTED = ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'];
/** Twilio refused before taking the message: wrong keys, or too many requests. */
const NOT_TAKEN = [401, 403, 429];

export class TwilioSmsSender implements SmsSender {
  readonly name = 'twilio';

  private constructor(
    private readonly accountSid: string,
    private readonly authToken: string,
    private readonly from: string,
  ) {}

  /** Null until all three settings are filled in. */
  static fromConfig(config: AppConfig): TwilioSmsSender | null {
    const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM } = config;
    return TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_FROM
      ? new TwilioSmsSender(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM)
      : null;
  }

  async send(phone: string, text: string): Promise<void> {
    const login = Buffer.from(`${this.accountSid}:${this.authToken}`);
    let response: Response;
    try {
      response = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}/Messages.json`,
        {
          method: 'POST',
          headers: { Authorization: `Basic ${login.toString('base64')}` },
          body: new URLSearchParams({ To: phone, From: this.from, Body: text }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
    } catch (error) {
      const { cause } = error as { cause?: { code?: string } };
      const notConnected = NOT_CONNECTED.includes(cause?.code ?? '');
      throw new DeliveryError(
        notConnected ? 'NO_CONNECTION' : 'NO_ANSWER',
        !notConnected,
      );
    }
    if (response.ok) return;
    // Twilio's message may quote the phone: keep only its code.
    const { code } = (await response.json().catch(() => ({}))) as {
      code?: number;
    };
    throw new DeliveryError(
      String(code ?? response.status),
      !NOT_TAKEN.includes(response.status),
    );
  }
}
