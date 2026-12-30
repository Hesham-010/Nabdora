import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { FilesModule } from '../files/files.module.js';
import { PatientAccountsModule } from '../patient-accounts/patient-accounts.module.js';
import { SpecializationsModule } from '../specializations/specializations.module.js';
import { UsersModule } from '../users/users.module.js';
import { ConsentTextsRepository } from './consent-texts.repository.js';
import { ConsentsController } from './dashboard/consents.controller.js';
import { MedicalHistoryController } from './dashboard/medical-history.controller.js';
import { PatientFilesController } from './dashboard/patient-files.controller.js';
import { PatientsController } from './dashboard/patients.controller.js';
import {
  ConsentText,
  MedicalItem,
  MedicalProfile,
  Patient,
  PatientAccountLink,
  PatientActivity,
  PatientConsent,
  PatientDoctor,
  PatientFile,
} from './patient.entities.js';
import {
  MedicalItemsRepository,
  MedicalProfilesRepository,
  PatientAccountLinksRepository,
  PatientActivityRepository,
  PatientConsentsRepository,
  PatientDoctorsRepository,
  PatientFilesRepository,
} from './patient-records.repositories.js';
import { PatientsRepository } from './patients.repository.js';
import { ConsentTextsService } from './services/consent-texts.service.js';
import { MedicalHistoryService } from './services/medical-history.service.js';
import { MyFilesService } from './services/my-files.service.js';
import { PatientAccessService } from './services/patient-access.service.js';
import { PatientActivityService } from './services/patient-activity.service.js';
import { PatientBookingsService } from './services/patient-bookings.service.js';
import { PatientConsentsService } from './services/patient-consents.service.js';
import { PatientDoctorsService } from './services/patient-doctors.service.js';
import { PatientFilesService } from './services/patient-files.service.js';
import { PatientLinksService } from './services/patient-links.service.js';
import { PatientMergeService } from './services/patient-merge.service.js';
import { PatientTransferService } from './services/patient-transfer.service.js';
import { PatientsService } from './services/patients.service.js';
import { MyFilesController } from './website/my-files.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Patient,
      PatientDoctor,
      PatientAccountLink,
      MedicalProfile,
      MedicalItem,
      PatientFile,
      ConsentText,
      PatientConsent,
      PatientActivity,
    ]),
    ClinicsModule,
    FilesModule,
    PatientAccountsModule,
    SpecializationsModule,
    UsersModule,
  ],
  controllers: [
    ConsentsController,
    PatientsController,
    MedicalHistoryController,
    PatientFilesController,
    MyFilesController,
  ],
  providers: [
    PatientsRepository,
    PatientDoctorsRepository,
    PatientAccountLinksRepository,
    MedicalProfilesRepository,
    MedicalItemsRepository,
    PatientFilesRepository,
    ConsentTextsRepository,
    PatientConsentsRepository,
    PatientActivityRepository,
    PatientAccessService,
    PatientsService,
    PatientDoctorsService,
    PatientTransferService,
    MedicalHistoryService,
    PatientFilesService,
    ConsentTextsService,
    PatientConsentsService,
    PatientLinksService,
    PatientBookingsService,
    PatientActivityService,
    PatientMergeService,
    MyFilesService,
  ],
  exports: [
    ConsentTextsService,
    MyFilesService,
    PatientAccessService,
    PatientBookingsService,
    PatientFilesService,
    PatientMergeService,
  ],
})
export class PatientsModule {}
