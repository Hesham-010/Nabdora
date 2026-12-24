import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  EmailVerificationHandler,
  type EmailVerificationLink,
  PasswordResetHandler,
  type PasswordResetLink,
} from '@nestjs/authentication';
import { html, Mailer } from '@nestjs/mail';
import { translate } from '../../i18n/translate.js';
import { PatientAccountsService } from '../../patient-accounts/services/patient-accounts.service.js';

/** Both languages in one email: the language of the reader is not known here. */
const compose = (kind: 'verify' | 'reset', to: string, url: string) => ({
  to,
  subject: `${translate('ar', `email.${kind}.subject`)} | ${translate('en', `email.${kind}.subject`)}`,
  html: html`<div dir="rtl">
      <p>${translate('ar', `email.${kind}.body`)}</p>
    </div>
    <p><a href="${url}">${url}</a></p>
    <div dir="ltr"><p>${translate('en', `email.${kind}.body`)}</p></div>`,
});

@Injectable()
export class PatientVerificationMailer extends EmailVerificationHandler {
  constructor(
    private readonly patients: PatientAccountsService,
    private readonly mailer: Mailer,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('emailVerification', this);
  }

  async send({ email, url }: EmailVerificationLink): Promise<void> {
    await this.mailer.send(compose('verify', email, url));
  }

  markVerified(id: string, email: string): Promise<boolean> {
    return this.patients.markVerified(id, email);
  }
}

@Injectable()
export class PatientPasswordResetMailer extends PasswordResetHandler {
  constructor(
    private readonly patients: PatientAccountsService,
    private readonly mailer: Mailer,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('passwordReset', this);
  }

  findUser(email: string) {
    return this.patients.findByEmail(email);
  }

  async send({ email, url }: PasswordResetLink): Promise<void> {
    await this.mailer.send(compose('reset', email, url));
  }

  updatePassword(id: string, passwordHash: string): Promise<void> {
    return this.patients.setPassword(id, passwordHash);
  }
}
