import { createSign } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig, type FirebaseAccount } from '../../config/app-config.js';
import { PushDevicesRepository } from '../push-devices.repository.js';
import {
  bodyOf,
  type Content,
  DeliveryError,
  type NotificationChannel,
  type Recipient,
  titleOf,
} from './notification-channel.js';

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const TIMEOUT_MS = 10_000;

const base64url = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/** Phones and browsers, through Firebase Cloud Messaging (HTTP v1). */
@Injectable()
export class PushChannel implements NotificationChannel {
  readonly name = 'push';
  readonly provider: string | null;
  readonly repeatable = true;
  private readonly account?: FirebaseAccount;
  private access?: { token: string; expiresAt: number };

  constructor(
    private readonly devices: PushDevicesRepository,
    config: AppConfig,
  ) {
    this.account = config.FIREBASE_SERVICE_ACCOUNT;
    this.provider = this.account ? 'firebase' : null;
  }

  addressesOf({ accountId }: Recipient): string[] | Promise<string[]> {
    return accountId ? this.devices.tokensOf(accountId) : [];
  }

  async send(token: string, { text }: Content): Promise<void> {
    const notification = { title: titleOf(text), body: bodyOf(text) };
    const access = await this.accessToken();
    const response = await request(
      `https://fcm.googleapis.com/v1/projects/${this.account!.projectId}/messages:send`,
      {
        headers: {
          Authorization: `Bearer ${access}`,
          'Content-Type': 'application/json',
        },
        // shortcut: `token` takes registration tokens and the newer installation ids, move to `fid` when Firebase removes it.
        body: JSON.stringify({ message: { token, notification } }),
      },
    );
    if (response.ok) return;
    const { error } = (await response.json().catch(() => ({}))) as {
      error?: { details?: { errorCode?: string }[] };
    };
    const code =
      error?.details?.find(({ errorCode }) => errorCode)?.errorCode ??
      String(response.status);
    // The app was removed from the device, or its token replaced.
    if (code === 'UNREGISTERED') await this.devices.deleteToken(token);
    if (response.status === 401) this.access = undefined;
    throw new DeliveryError(code, [400, 404].includes(response.status));
  }

  /** Google's access token, which works for an hour. */
  private async accessToken(): Promise<string> {
    if (this.access && this.access.expiresAt > Date.now()) {
      return this.access.token;
    }
    const { clientEmail, privateKey } = this.account!;
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })}`;
    const signature = createSign('RSA-SHA256')
      .update(unsigned)
      .sign(privateKey, 'base64url');
    const response = await request(TOKEN_URL, {
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }),
    });
    if (!response.ok) {
      throw new DeliveryError(`GOOGLE_SIGN_IN_${response.status}`, false);
    }
    const { access_token: token, expires_in: seconds } =
      (await response.json()) as { access_token: string; expires_in: number };
    // A minute early, so it does not expire on the way.
    this.access = { token, expiresAt: Date.now() + (seconds - 60) * 1000 };
    return token;
  }
}

async function request(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      method: 'POST',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new DeliveryError('NO_ANSWER', false);
  }
}
