import { Module, type OnModuleInit } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicsModule } from '../clinics/clinics.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { PatientsModule } from '../patients/patients.module.js';
import { PatientMergeService } from '../patients/services/patient-merge.service.js';
import { ServicesModule } from '../services/services.module.js';
import { SpecializationsModule } from '../specializations/specializations.module.js';
import { UsersModule } from '../users/users.module.js';
import { VisitsModule } from '../visits/visits.module.js';
import { Appointment, BookingSettings } from './appointment.entities.js';
import { AppointmentsRepository } from './appointments.repository.js';
import { BookingSettingsRepository } from './booking-settings.repository.js';
import { AppointmentsController } from './dashboard/appointments.controller.js';
import { BookingSettingsController } from './dashboard/booking-settings.controller.js';
import { AppointmentConflictsService } from './services/appointment-conflicts.service.js';
import { AppointmentNotifierService } from './services/appointment-notifier.service.js';
import { AppointmentRemindersService } from './services/appointment-reminders.service.js';
import { AppointmentsService } from './services/appointments.service.js';
import { AvailabilityService } from './services/availability.service.js';
import { BookingSettingsService } from './services/booking-settings.service.js';
import { MyAppointmentsService } from './services/my-appointments.service.js';
import { MyAppointmentsController } from './website/my-appointments.controller.js';
import { MyVisitsController } from './website/my-visits.controller.js';
import { SlotsController } from './website/slots.controller.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([Appointment, BookingSettings]),
    ClinicsModule,
    NotificationsModule,
    PatientsModule,
    ServicesModule,
    SpecializationsModule,
    UsersModule,
    VisitsModule,
  ],
  controllers: [
    AppointmentsController,
    BookingSettingsController,
    SlotsController,
    MyAppointmentsController,
    MyVisitsController,
  ],
  providers: [
    AppointmentsRepository,
    BookingSettingsRepository,
    AvailabilityService,
    BookingSettingsService,
    AppointmentNotifierService,
    AppointmentRemindersService,
    AppointmentsService,
    AppointmentConflictsService,
    MyAppointmentsService,
  ],
  exports: [AppointmentsService],
})
export class AppointmentsModule implements OnModuleInit {
  constructor(
    private readonly merges: PatientMergeService,
    private readonly appointments: AppointmentsRepository,
  ) {}

  onModuleInit(): void {
    this.merges.addTable(this.appointments);
  }
}
