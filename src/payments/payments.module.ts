import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { PatientMergeService } from '../patients/services/patient-merge.service.js';
import { ServicesModule } from '../services/services.module.js';
import { SpecializationsModule } from '../specializations/specializations.module.js';
import { PlanStepsService } from '../treatment-plans/services/plan-steps.service.js';
import { TreatmentPlansModule } from '../treatment-plans/treatment-plans.module.js';
import { VisitsModule } from '../visits/visits.module.js';
import { InvoicesController } from './dashboard/invoices.controller.js';
import {
  PaymentsController,
  PaymentSettingsController,
} from './dashboard/payments.controller.js';
import { InvoicesRepository } from './invoices.repository.js';
import { PaymentSettingsRepository } from './payment-settings.repository.js';
import {
  Invoice,
  InvoiceEntry,
  InvoiceLine,
  PaymentSettings,
} from './payment.entities.js';
import { InvoicesService } from './services/invoices.service.js';
import { IssuingService } from './services/issuing.service.js';
import { PaymentNotifierService } from './services/payment-notifier.service.js';
import { PaymentSettingsService } from './services/payment-settings.service.js';
import { PaymentsService } from './services/payments.service.js';
import { MyInvoicesController } from './website/my-invoices.controller.js';

/** It depends on visits, treatment plans and patients, never the reverse. */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      Invoice,
      InvoiceLine,
      InvoiceEntry,
      PaymentSettings,
    ]),
    ClinicsModule,
    NotificationsModule,
    PatientsModule,
    ServicesModule,
    SpecializationsModule,
    TreatmentPlansModule,
    VisitsModule,
  ],
  controllers: [
    InvoicesController,
    PaymentsController,
    PaymentSettingsController,
    MyInvoicesController,
  ],
  providers: [
    InvoicesRepository,
    PaymentSettingsRepository,
    PaymentSettingsService,
    InvoicesService,
    PaymentNotifierService,
    PaymentsService,
    IssuingService,
  ],
})
export class PaymentsModule implements OnModuleInit {
  constructor(
    private readonly merges: PatientMergeService,
    private readonly invoices: InvoicesRepository,
    private readonly steps: PlanStepsService,
  ) {}

  onModuleInit(): void {
    this.merges.addTable(this.invoices);
    this.steps.useInvoices({
      countOf: (steps, manager) => this.invoices.countOfSteps(steps, manager),
      listOf: (steps) => this.invoices.summariesOfSteps(steps),
    });
  }
}
