import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { RolesModule } from '../roles/roles.module.js';
import { UsersModule } from '../users/users.module.js';
import { RegistrationController } from './dashboard/registration.controller.js';
import { RegistrationService } from './services/registration.service.js';

@Module({
  imports: [AuthModule, ClinicsModule, RolesModule, UsersModule],
  controllers: [RegistrationController],
  providers: [RegistrationService],
  exports: [RegistrationService],
})
export class RegistrationModule {}
