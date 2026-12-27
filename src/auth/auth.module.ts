import { Module } from '@nestjs/common';
import { AuthenticationModule } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppConfig } from '../config/app-config.js';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PatientAccountsModule } from '../patient-accounts/patient-accounts.module.js';
import { UsersModule } from '../users/users.module.js';
import {
  EmailTokenEntity,
  RefreshTokenEntity,
  SessionEntity,
} from './auth.entities.js';
import { AuthStore } from './auth.store.js';
import { DashboardAuthController } from './dashboard/auth.controller.js';
import { StaffEmailsController } from './dashboard/staff-emails.controller.js';
import { throttlers } from './limit-attempts.js';
import { PermissionPolicy } from './permission.policy.js';
import { ABSOLUTE_DAYS, IDLE_DAYS } from './refresh-cookie.js';
import { DeviceSessionsService } from './services/device-sessions.service.js';
import {
  PatientPasswordResetMailer,
  PatientVerificationMailer,
} from './services/patient-mailer.js';
import { StaffEmailsService } from './services/staff-emails.service.js';
import { PatientAuthStrategy } from './strategies/patient-auth.strategy.js';
import { UserAuthStrategy } from './strategies/user-auth.strategy.js';
import { PatientAuthController } from './website/patient-auth.controller.js';

@Module({
  imports: [
    // Before AuthorizationModule: global guards run in this order.
    AuthenticationModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (config: AppConfig) => ({
        session: {
          idleTtl: `${IDLE_DAYS}d`,
          absoluteTtl: `${ABSOLUTE_DAYS}d`,
        },
        accessToken: {
          key: config.JWT_SECRET,
          issuer: 'nabdora-api',
          audience: 'nabdora',
          ttl: '10m',
        },
        refreshToken: {
          ttl: `${IDLE_DAYS}d`,
          absoluteTtl: `${ABSOLUTE_DAYS}d`,
        },
        emailVerification: { url: `${config.WEBSITE_URL}/verify-email` },
        passwordReset: { url: `${config.WEBSITE_URL}/reset-password` },
      }),
    }),
    AuthorizationModule.forRoot(),
    ThrottlerModule.forRoot(throttlers),
    TypeOrmModule.forFeature([
      SessionEntity,
      RefreshTokenEntity,
      EmailTokenEntity,
    ]),
    ClinicsModule,
    NotificationsModule,
    UsersModule,
    PatientAccountsModule,
  ],
  controllers: [
    DashboardAuthController,
    StaffEmailsController,
    PatientAuthController,
  ],
  providers: [
    AuthStore,
    UserAuthStrategy,
    PatientAuthStrategy,
    PermissionPolicy,
    PatientVerificationMailer,
    PatientPasswordResetMailer,
    DeviceSessionsService,
    StaffEmailsService,
  ],
  exports: [StaffEmailsService],
})
export class AuthModule {}
