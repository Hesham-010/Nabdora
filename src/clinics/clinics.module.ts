import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FilesModule } from '../files/files.module.js';
import { Clinic } from './clinic.entity.js';
import { ClinicsRepository } from './clinics.repository.js';
import { ClinicsController } from './dashboard/clinics.controller.js';
import { ClinicsService } from './services/clinics.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Clinic]), FilesModule],
  controllers: [ClinicsController],
  providers: [ClinicsRepository, ClinicsService],
  exports: [ClinicsService],
})
export class ClinicsModule {}
