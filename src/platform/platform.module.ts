import { Module } from '@nestjs/common';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { RolesModule } from '../roles/roles.module.js';
import { UsersModule } from '../users/users.module.js';
import { PlatformClinicsController } from './dashboard/platform-clinics.controller.js';
import { PlatformService } from './services/platform.service.js';

@Module({
  imports: [ClinicsModule, RolesModule, UsersModule],
  controllers: [PlatformClinicsController],
  providers: [PlatformService],
})
export class PlatformModule {}
