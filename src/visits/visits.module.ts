import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { PatientMergeService } from '../patients/services/patient-merge.service.js';
import { ServicesModule } from '../services/services.module.js';
import { SpecializationsModule } from '../specializations/specializations.module.js';
import { UsersModule } from '../users/users.module.js';
import { VisitsController } from './dashboard/visits.controller.js';
import { QueueService } from './services/queue.service.js';
import { RecordDetailsService } from './services/record-details.service.js';
import { VisitsService } from './services/visits.service.js';
import {
  Visit,
  VisitAddendum,
  VisitMedication,
  VisitService,
} from './visit.entities.js';
import { VisitsRepository } from './visits.repository.js';

/** The appointments module depends on this one, never the reverse. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Visit,
      VisitMedication,
      VisitService,
      VisitAddendum,
    ]),
    ClinicsModule,
    PatientsModule,
    ServicesModule,
    SpecializationsModule,
    UsersModule,
  ],
  controllers: [VisitsController],
  providers: [
    VisitsRepository,
    RecordDetailsService,
    QueueService,
    VisitsService,
  ],
  exports: [RecordDetailsService, QueueService, VisitsService],
})
export class VisitsModule implements OnModuleInit {
  constructor(
    private readonly merges: PatientMergeService,
    private readonly visits: VisitsRepository,
  ) {}

  onModuleInit(): void {
    this.merges.addTable(this.visits);
  }
}
