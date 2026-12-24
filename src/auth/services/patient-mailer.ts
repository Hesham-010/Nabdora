import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  EmailVerificationHandler,
  type EmailVerificationLink,
  PasswordResetHandler,
  type PasswordResetLink,
} from '@nestjs/authentication';
import { PatientAccountsService } from '../../patient-accounts/services/patient-accounts.service.js';
import { LinkEmails } from './link-emails.js';

@Injectable()
export class PatientVerificationMailer extends EmailVerificationHandler {
  constructor(
    private readonly patients: PatientAccountsService,
    private readonly emails: LinkEmails,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('emailVerification', this);
  }

  send({ email, url, expiresAt }: EmailVerificationLink): Promise<void> {
    return this.emails.send({
      kind: 'verify',
      to: email,
      url,
      expiresAt: expiresAt.getTime(),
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
    private readonly emails: LinkEmails,
    registry: AuthenticationRegistry,
  ) {
    super();
    registry.registerHandler('passwordReset', this);
  }

  findUser(email: string) {
    return this.patients.findByEmail(email);
  }

  send({ email, url, expiresAt }: PasswordResetLink): Promise<void> {
    return this.emails.send({
      kind: 'reset',
      to: email,
      url,
      expiresAt: expiresAt.getTime(),
    });
  }

  updatePassword(id: string, passwordHash: string): Promise<void> {
    return this.patients.setPassword(id, passwordHash);
  }
}
