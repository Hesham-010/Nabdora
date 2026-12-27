import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesModule } from '../files/files.module.js';
import { Clinic, ClinicImage } from './clinic.entity.js';
import { ClinicImagesRepository } from './clinic-images.repository.js';
import { ClinicsRepository } from './clinics.repository.js';
import { BranchesController } from './dashboard/branches.controller.js';
import { ClinicsController } from './dashboard/clinics.controller.js';
import { ClinicImagesService } from './services/clinic-images.service.js';
import { ClinicsService } from './services/clinics.service.js';
import { WebsiteClinicsController } from './website/clinics.controller.js';

@Module({
  imports: [TypeOrmModule.forFeature([Clinic, ClinicImage]), FilesModule],
  controllers: [
    ClinicsController,
    BranchesController,
    WebsiteClinicsController,
  ],
  providers: [
    ClinicsRepository,
    ClinicImagesRepository,
    ClinicsService,
    ClinicImagesService,
  ],
  exports: [ClinicsService, ClinicImagesService],
})
export class ClinicsModule {}
