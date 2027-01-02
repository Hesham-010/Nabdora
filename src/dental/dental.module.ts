import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientsModule } from '../patients/patients.module.js';
import { PatientMergeService } from '../patients/services/patient-merge.service.js';
import { ServicesModule } from '../services/services.module.js';
import { SpecializationsModule } from '../specializations/specializations.module.js';
import { PlanStepsService } from '../treatment-plans/services/plan-steps.service.js';
import { TreatmentPlansModule } from '../treatment-plans/treatment-plans.module.js';
import { VisitsModule } from '../visits/visits.module.js';
import { DentalController } from './dashboard/dental.controller.js';
import { DentalRecord, ServiceEffect } from './dental.entities.js';
import { DentalRepository } from './dental.repository.js';
import { DentalChartService } from './services/dental-chart.service.js';
import { ServiceEffectsService } from './services/service-effects.service.js';

/** For dental specializations only. Nothing depends on it. */
@Module({
  imports: [
    TypeOrmModule.forFeature([DentalRecord, ServiceEffect]),
    PatientsModule,
    ServicesModule,
    SpecializationsModule,
    TreatmentPlansModule,
    VisitsModule,
  ],
  controllers: [DentalController],
  providers: [DentalRepository, ServiceEffectsService, DentalChartService],
})
export class DentalModule implements OnModuleInit {
  constructor(
    private readonly merges: PatientMergeService,
    private readonly dental: DentalRepository,
    private readonly steps: PlanStepsService,
    private readonly effects: ServiceEffectsService,
    private readonly chart: DentalChartService,
  ) {}

  onModuleInit(): void {
    this.merges.addTable(this.dental);
    this.steps.useTeeth({
      check: (plan, steps) => this.effects.checkSteps(plan, steps),
      apply: (...work) => this.chart.applySteps(...work),
    });
  }
}
