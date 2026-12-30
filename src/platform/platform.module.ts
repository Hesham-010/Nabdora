import { Module } from '@nestjs/common';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { RegistrationModule } from '../registration/registration.module.js';
import { SpecializationsModule } from '../specializations/specializations.module.js';
import { UsersModule } from '../users/users.module.js';
import { PlatformClinicsController } from './dashboard/platform-clinics.controller.js';
import { PlatformConsentTextsController } from './dashboard/platform-consent-texts.controller.js';
import { PlatformNotificationsController } from './dashboard/platform-notifications.controller.js';
import { PlatformSpecializationsController } from './dashboard/platform-specializations.controller.js';
import { PlatformService } from './services/platform.service.js';

@Module({
  imports: [
    ClinicsModule,
    NotificationsModule,
    PatientsModule,
    RegistrationModule,
    SpecializationsModule,
    UsersModule,
  ],
  controllers: [
    PlatformClinicsController,
    PlatformConsentTextsController,
    PlatformNotificationsController,
    PlatformSpecializationsController,
  ],
  providers: [PlatformService],
})
export class PlatformModule {}
