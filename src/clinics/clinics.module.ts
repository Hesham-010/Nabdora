import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Clinic } from './clinic.entity.js';
import { ClinicsRepository } from './clinics.repository.js';
import { ClinicsService } from './services/clinics.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([Clinic])],
  providers: [ClinicsRepository, ClinicsService],
  exports: [ClinicsService],
})
export class ClinicsModule {}
