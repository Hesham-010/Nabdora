import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  EmailVerificationHandler,
  type EmailVerificationLink,
  PasswordResetHandler,
  type PasswordResetLink,
} from '@nestjs/authentication';
import {
  type Notification,
  NotificationsService,
} from '../../notifications/services/notifications.service.js';
import { PatientAccountsService } from '../../patient-accounts/services/patient-accounts.service.js';

/** The email is all this does, so a failure must reach the caller. */
export async function sendLink(
  notifications: NotificationsService,
  notification: Notification,
): Promise<void> {
  if (!(await notifications.send(notification))) {
    throw new Error(`The ${notification.type} email was not sent`);
  }
}

@Injectable()
export class PatientVerificationMailer extends EmailVerificationHandler {
  constructor(
    private readonly patients: PatientAccountsService,
    private readonly notifications: NotificationsService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('emailVerification', this);
  }

  async send({
    userId,
    email,
    url,
    expiresAt,
  }: EmailVerificationLink): Promise<void> {
    const lang = await this.patients.langOf(userId);
    return sendLink(this.notifications, {
      type: 'emailVerification',
      to: { accountId: userId, email, lang },
      url,
      expiresAt,
    });
  }

  markVerified(id: string, email: string): Promise<boolean> {
    return this.patients.markVerified(id, email);
  }
}

@Injectable()
export class PatientPasswordResetMailer extends PasswordResetHandler {
  constructor(
    private readonly patients: PatientAccountsService,
    private readonly notifications: NotificationsService,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('passwordReset', this);
  }

  findUser(email: string) {
    return this.patients.findByEmail(email);
  }

  async send({
    userId,
    email,
    url,
    expiresAt,
  }: PasswordResetLink): Promise<void> {
    const lang = await this.patients.langOf(userId);
    return sendLink(this.notifications, {
      type: 'passwordReset',
      to: { accountId: userId, email, lang },
      url,
      expiresAt,
    });
  }

  updatePassword(id: string, passwordHash: string): Promise<void> {
    return this.patients.setPassword(id, passwordHash);
  }
}
