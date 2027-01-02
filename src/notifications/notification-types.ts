export const channelNames = ['email', 'sms', 'push'] as const;
export type ChannelName = (typeof channelNames)[number];

interface TypeRule {
  /** The channels it may go through. */
  channels: ChannelName[];
  /** Sent whatever the switches say, such as an email without which nobody can sign in. */
  required?: true;
}

/**
 * Every notification the system sends. A new one is a line here and its
 * `notification.<type>.title` and `.body` in `messages.ts`. SMS and push show
 * on a locked screen: their texts and params never hold medical details.
 */
export const notificationTypes = {
  emailVerification: { channels: ['email'], required: true },
  passwordReset: { channels: ['email'], required: true },
  /** To the super admin: it waits for approval. */
  clinicRegistered: { channels: ['email', 'push'] },
  /** To its owners: the website shows it now. */
  clinicApproved: { channels: ['email', 'push'] },
  // To the patient, and to every website account that sees the file.
  appointmentBooked: { channels: ['email', 'sms', 'push'] },
  appointmentReminder: { channels: ['email', 'sms', 'push'] },
  appointmentChanged: { channels: ['email', 'sms', 'push'] },
  appointmentCancelled: { channels: ['email', 'sms', 'push'] },
  // What a patient did on the website. To the doctor and whoever sees every appointment of the place.
  onlineBooked: { channels: ['push'] },
  onlineChanged: { channels: ['push'] },
  onlineCancelled: { channels: ['push'] },
  // Money that moved, to the patient, so a wrong record is noticed.
  paymentReceived: { channels: ['email', 'push'] },
  paymentRefunded: { channels: ['email', 'push'] },
  paymentCancelled: { channels: ['email', 'push'] },
  /** To the patient: the clinic showed or changed their treatment plan. */
  planUpdated: { channels: ['email', 'push'] },
  /** Only to whoever turned it on, for that plan. */
  medicationReminder: { channels: ['push'] },
  /** The super admin's test, which also works before a channel is switched on. */
  test: { channels: ['email', 'sms', 'push'], required: true },
} satisfies Record<string, TypeRule>;

export type NotificationType = keyof typeof notificationTypes;
export const typeNames = Object.keys(notificationTypes) as NotificationType[];
export const ruleOf = (type: NotificationType): TypeRule =>
  notificationTypes[type];

/** Until the super admin changes them. SMS costs money, so it starts off. */
export const channelDefaults: Record<ChannelName, boolean> = {
  email: true,
  sms: false,
  push: true,
};
