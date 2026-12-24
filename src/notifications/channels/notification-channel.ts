import type { ChannelName } from '../notification-types.js';

export interface Recipient {
  /** `users.id` or `patient_accounts.id`. Push goes to the devices signed in to it. */
  accountId?: string;
  email?: string;
  phone?: string;
}

/** What a channel turns into its own message. */
export interface Content {
  text: Record<'ar' | 'en', { title: string; body: string }>;
  /** Shown in emails only. */
  url?: string;
}

// Both languages in one message: the language of the reader is not known here.
// shortcut: an SMS in two languages costs more parts, send one when accounts store a language.
export const titleOf = ({ ar, en }: Content['text']) =>
  `${ar.title} | ${en.title}`;
export const bodyOf = ({ ar, en }: Content['text']) => `${ar.body}\n${en.body}`;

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
