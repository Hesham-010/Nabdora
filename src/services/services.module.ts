import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { FilesModule } from '../files/files.module.js';
import { SpecializationsModule } from '../specializations/specializations.module.js';
import { ClinicService } from './clinic-service.entity.js';
import { ServicesController } from './dashboard/services.controller.js';
import { ServicesRepository } from './services.repository.js';
import { ServicesService } from './services/services.service.js';
import { WebsiteServicesController } from './website/services.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([ClinicService]),
    ClinicsModule,
    FilesModule,
    SpecializationsModule,
  ],
  controllers: [ServicesController, WebsiteServicesController],
  providers: [ServicesRepository, ServicesService],
  exports: [ServicesService],
})
export class ServicesModule {}
