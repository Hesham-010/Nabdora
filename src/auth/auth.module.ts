import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { LogMailTransport, MailModule, SmtpTransport } from '@nestjs/mail';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientAccountsModule } from '../patient-accounts/patient-accounts.module.js';
import { UsersModule } from '../users/users.module.js';
import {
  EmailTokenEntity,
  RefreshTokenEntity,
  SessionEntity,
} from './auth.entities.js';
import { AuthStore } from './auth.store.js';
import { DashboardAuthController } from './dashboard/auth.controller.js';
import { throttlers } from './limit-attempts.js';
import { PermissionPolicy } from './permission.policy.js';
import { ABSOLUTE_DAYS, IDLE_DAYS } from './refresh-cookie.js';
import { DeviceSessionsService } from './services/device-sessions.service.js';
import {
  PatientPasswordResetMailer,
  PatientVerificationMailer,
} from './services/patient-mailer.js';
import { PatientAuthStrategy } from './strategies/patient-auth.strategy.js';
import { UserAuthStrategy } from './strategies/user-auth.strategy.js';
import { PatientAuthController } from './website/patient-auth.controller.js';

@Module({
  imports: [
    // Before AuthorizationModule: global guards run in this order.
    AuthenticationModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const website = config
          .getOrThrow<string>('WEBSITE_URL')
          .replace(/\/$/, '');
        return {
          session: {
            idleTtl: `${IDLE_DAYS}d`,
            absoluteTtl: `${ABSOLUTE_DAYS}d`,
          },
          accessToken: {
            key: config.getOrThrow<string>('JWT_SECRET'),
            issuer: 'nabdora-api',
            audience: 'nabdora',
            ttl: '10m',
          },
          refreshToken: {
            ttl: `${IDLE_DAYS}d`,
            absoluteTtl: `${ABSOLUTE_DAYS}d`,
          },
          emailVerification: { url: `${website}/verify-email` },
          passwordReset: { url: `${website}/reset-password` },
        };
      },
    }),
    AuthorizationModule.forRoot(),
    ThrottlerModule.forRoot(throttlers),
    MailModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const url = config.get<string>('SMTP_URL');
        return {
          transport: url ? new SmtpTransport({ url }) : new LogMailTransport(),
          from: config.get<string>('MAIL_FROM') ?? 'Nabdora <dev@localhost>',
        };
      },
    }),
    TypeOrmModule.forFeature([
      SessionEntity,
      RefreshTokenEntity,
      EmailTokenEntity,
    ]),
    UsersModule,
    PatientAccountsModule,
  ],
  controllers: [DashboardAuthController, PatientAuthController],
  providers: [
    AuthStore,
    UserAuthStrategy,
    PatientAuthStrategy,
    PermissionPolicy,
    PatientVerificationMailer,
    PatientPasswordResetMailer,
    DeviceSessionsService,
  ],
})
export class AuthModule {}
