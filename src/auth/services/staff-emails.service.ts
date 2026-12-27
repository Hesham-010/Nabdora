import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  type AuthenticationRegistry,
  AuthenticationStorage,
  type EmailVerificationHandler,
  EmailVerificationService,
  PasswordHasher,
  type PasswordResetHandler,
  PasswordResetService,
  SessionService,
  SignInService,
  TokenService,
} from '@nestjs/authentication';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { AppConfig } from '../../config/app-config.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { UsersService } from '../../users/services/users.service.js';
import { sendLink } from './patient-mailer.js';

/**
 * Confirms the emails of dashboard accounts, and resets their passwords by email.
 * The library takes one handler for each of the two, and the patients have it: one
 * email may belong to a patient and to an owner. So these are its same services
 * again, with their own handlers and links.
 */
@Injectable()
export class StaffEmailsService implements OnModuleDestroy {
  private readonly logger = new Logger(StaffEmailsService.name);
  private readonly verification: EmailVerificationService;
  private readonly passwordReset: PasswordResetService;

  constructor(
    private readonly users: UsersService,
    private readonly clinics: ClinicsService,
    private readonly notifications: NotificationsService,
    config: AppConfig,
    storage: AuthenticationStorage,
    hasher: PasswordHasher,
    sessions: SessionService,
    tokens: TokenService,
    signIn: SignInService,
  ) {
    const handlers: {
      emailVerification: EmailVerificationHandler;
      passwordReset: PasswordResetHandler;
    } = {
      emailVerification: {
        send: ({ userId, email, url, expiresAt }) =>
          sendLink(notifications, {
            type: 'emailVerification',
            to: { accountId: userId, email },
            url,
            expiresAt,
          }),
        markVerified: (id, email) => this.markVerified(id, email),
        // For routes that need a confirmed email: no dashboard route does.
        isVerified: () => false,
      },
      passwordReset: {
        findUser: async (address) => {
          const user = await users.findByVerifiedEmail(address);
          return user && { ...user, email: address };
        },
        send: ({ userId, email, url, expiresAt }) =>
          sendLink(notifications, {
            type: 'passwordReset',
            to: { accountId: userId, email },
            url,
            expiresAt,
          }),
        updatePassword: (id, passwordHash) =>
          users.setPassword(id, passwordHash),
      },
    };
    const registry = {
      handler: (feature: keyof typeof handlers) => handlers[feature],
    } as AuthenticationRegistry;
    const site = config.DASHBOARD_URL ?? 'http://localhost:3002';
    this.verification = new EmailVerificationService(storage, registry, {
      emailVerification: { url: `${site}/verify-email` },
    });
    this.passwordReset = new PasswordResetService(
      storage,
      registry,
      hasher,
      sessions,
      tokens,
      signIn,
      { passwordReset: { url: `${site}/reset-password` } },
    );
  }

  /** Waits for the emails on their way out, as Nest does for its own instance. */
  async onModuleDestroy(): Promise<void> {
    await this.passwordReset.onModuleDestroy();
  }

  /** Never throws: the account exists already, and its owner can ask for the link again. */
  async sendVerification(user: {
    id: string;
    email: string | null;
  }): Promise<void> {
    const { id, email } = user;
    if (!email) return;
    try {
      await this.verification.send({ id, email });
    } catch {
      this.logger.error(`Could not send the confirmation email of ${id}`);
    }
  }

  /** Tells nothing about the account: whoever asks may not be its owner. */
  async resendVerification(phone: string): Promise<void> {
    const user = await this.users.findByPhone(phone);
    if (user && !user.emailVerifiedAt && !user.disabledAt) {
      await this.sendVerification(user);
    }
  }

  async verify(token: string): Promise<boolean> {
    return (await this.verification.verify(token)) !== null;
  }

  /** Answers at once, whether or not the email has an account. */
  requestPasswordReset(email: string): void {
    this.passwordReset.request(email);
  }

  /** Signs every device out. */
  async resetPassword(token: string, password: string): Promise<boolean> {
    return (await this.passwordReset.reset(token, password)) !== null;
  }

  private async markVerified(id: string, email: string): Promise<boolean> {
    const verified = await this.users.markVerified(id, email);
    if (verified?.newClinicId) await this.announce(verified.newClinicId);
    return verified !== null;
  }

  /** A clinic that registered itself waits for the super admin's approval. */
  private async announce(clinicId: string): Promise<void> {
    const { nameAr } = await this.clinics.getMain(clinicId);
    for (const { id, email } of await this.users.superAdmins()) {
      await this.notifications.send({
        type: 'clinicRegistered',
        to: { accountId: id, email: email ?? undefined },
        clinicId,
        params: { clinic: nameAr },
      });
    }
  }
}
