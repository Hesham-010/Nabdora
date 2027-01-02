import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { AppointmentsModule } from './appointments/appointments.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AppConfigModule } from './config/app-config.module.js';
import { DentalModule } from './dental/dental.module.js';
import { DatabaseModule } from './database/database.module.js';
import { ErrorsModule } from './errors/errors.module.js';
import { PatientsModule } from './patients/patients.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { RabbitMqModule } from './rabbitmq/rabbitmq.module.js';
import { RedisModule } from './redis/redis.module.js';
import { ResponseInterceptor } from './response/response.interceptor.js';
import { RegistrationModule } from './registration/registration.module.js';
import { ServicesModule } from './services/services.module.js';
import { SpecializationsModule } from './specializations/specializations.module.js';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { PaymentsModule } from './payments/payments.module.js';
import { TreatmentPlansModule } from './treatment-plans/treatment-plans.module.js';
import { VisitsModule } from './visits/visits.module.js';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    AppConfigModule,
    DatabaseModule,
    RedisModule,
    RabbitMqModule,
    ErrorsModule,
    AuthModule,
    PlatformModule,
    RegistrationModule,
    SpecializationsModule,
    ServicesModule,
    PatientsModule,
    AppointmentsModule,
    PaymentsModule,
    TreatmentPlansModule,
    DentalModule,
    VisitsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule {}
