import type { Lang } from '../../i18n/messages.js';
import type { ChannelName } from '../notification-types.js';

export interface Recipient {
  /** `users.id` or `patient_accounts.id`. Push goes to the devices signed in to it. */
  accountId?: string;
  email?: string;
  phone?: string;
  /** Of the reader, such as `patient_accounts.lang`. Arabic when missing. */
  lang?: Lang;
}

/** What a channel turns into its own message. */
export interface Content {
  lang: Lang;
  title: string;
  body: string;
  /** Shown in emails only. */
  url?: string;
}

/** The one failure a channel throws on purpose. `code` is safe to log and to show. */
export class DeliveryError extends Error {
  constructor(
    readonly code: string,
    /** Trying again cannot help, or could send the message twice. */
    readonly permanent: boolean,
  ) {
    super(`Not delivered, code ${code}`);
  }
}

/** Strategy: one way to reach a person. */
export interface NotificationChannel {
  readonly name: ChannelName;
  /** The service behind it, or null when it has no settings and cannot send. */
  readonly provider: string | null;
  /** False when a second copy costs money: a message that may have gone out is never sent again. */
  readonly repeatable: boolean;
  /** Every address of the recipient on this channel. */
  addressesOf(recipient: Recipient): string[] | Promise<string[]>;
  send(address: string, content: Content): Promise<void>;
}

export const NOTIFICATION_CHANNELS = Symbol('NOTIFICATION_CHANNELS');
