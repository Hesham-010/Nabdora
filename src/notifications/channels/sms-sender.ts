/**
 * Adapter of one SMS company. `send` throws a `DeliveryError`, temporary only
 * when the company surely did not take the message. Anything else, a timeout
 * included, is permanent: trying again could pay for the same SMS twice.
 */
export interface SmsSender {
  readonly name: string;
  send(phone: string, text: string): Promise<void>;
}

/** Null when the company's settings are missing. */
export const SMS_SENDER = Symbol('SMS_SENDER');
