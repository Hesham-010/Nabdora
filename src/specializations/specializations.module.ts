import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { FilesModule } from '../files/files.module.js';
import { UsersModule } from '../users/users.module.js';
import { ClinicSpecializationsRepository } from './clinic-specializations.repository.js';
import { ClosuresRepository } from './closures.repository.js';
import { ClosuresController } from './dashboard/closures.controller.js';
import { SpecializationsController } from './dashboard/specializations.controller.js';
import { ClinicSpecializationsService } from './services/clinic-specializations.service.js';
import { DoctorScheduleService } from './services/doctor-schedule.service.js';
import { SpecializationsService } from './services/specializations.service.js';
import { SpecializationDoctorsRepository } from './specialization-doctors.repository.js';
import {
  ClinicClosure,
  ClinicSpecialization,
  Specialization,
  SpecializationDoctor,
  SpecializationTime,
} from './specialization.entities.js';
import { SpecializationTimesRepository } from './specialization-times.repository.js';
import { SpecializationsRepository } from './specializations.repository.js';
import { WebsiteSpecializationsController } from './website/specializations.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Specialization,
      ClinicSpecialization,
      SpecializationDoctor,
      SpecializationTime,
      ClinicClosure,
    ]),
    ClinicsModule,
    FilesModule,
    UsersModule,
  ],
  controllers: [
    SpecializationsController,
    ClosuresController,
    WebsiteSpecializationsController,
  ],
  providers: [
    SpecializationsRepository,
    ClinicSpecializationsRepository,
    SpecializationDoctorsRepository,
    SpecializationTimesRepository,
    ClosuresRepository,
    SpecializationsService,
    ClinicSpecializationsService,
    DoctorScheduleService,
  ],
  exports: [
    SpecializationsService,
    ClinicSpecializationsService,
    DoctorScheduleService,
  ],
})
export class SpecializationsModule {}
