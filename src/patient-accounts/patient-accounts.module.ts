import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PatientAccount } from './patient-account.entity.js';
import { PatientAccountsRepository } from './patient-accounts.repository.js';
import { PatientAccountsService } from './services/patient-accounts.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([PatientAccount])],
  providers: [PatientAccountsRepository, PatientAccountsService],
  exports: [PatientAccountsService],
})
export class PatientAccountsModule {}
