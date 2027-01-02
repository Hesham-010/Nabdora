import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { PatientMergeService } from '../patients/services/patient-merge.service.js';
import { ServicesModule } from '../services/services.module.js';
import { SpecializationsModule } from '../specializations/specializations.module.js';
import { VisitsModule } from '../visits/visits.module.js';
import { PlanWorkController } from './dashboard/plan-work.controller.js';
import { TreatmentPlansController } from './dashboard/treatment-plans.controller.js';
import { MedicationRemindersService } from './services/medication-reminders.service.js';
import { PlanNotifierService } from './services/plan-notifier.service.js';
import { PlanStepsService } from './services/plan-steps.service.js';
import { TreatmentPlansService } from './services/treatment-plans.service.js';
import {
  PlanMedication,
  PlanReminder,
  PlanStep,
  PlanWork,
  TreatmentPlan,
} from './treatment-plan.entities.js';
import { TreatmentPlansRepository } from './treatment-plans.repository.js';
import { MyTreatmentPlansController } from './website/my-treatment-plans.controller.js';

/** It depends on visits and appointments, never the reverse. The payments module depends on this one. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      TreatmentPlan,
      PlanMedication,
      PlanStep,
      PlanWork,
      PlanReminder,
    ]),
    AppointmentsModule,
    ClinicsModule,
    NotificationsModule,
    PatientsModule,
    ServicesModule,
    SpecializationsModule,
    VisitsModule,
  ],
  controllers: [
    TreatmentPlansController,
    PlanWorkController,
    MyTreatmentPlansController,
  ],
  providers: [
    TreatmentPlansRepository,
    PlanStepsService,
    PlanNotifierService,
    TreatmentPlansService,
    MedicationRemindersService,
  ],
  exports: [PlanStepsService],
})
export class TreatmentPlansModule implements OnModuleInit {
  constructor(
    private readonly merges: PatientMergeService,
    private readonly plans: TreatmentPlansRepository,
  ) {}

  onModuleInit(): void {
    this.merges.addTable(this.plans);
  }
}
