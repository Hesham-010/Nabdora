import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthPatient } from '../../auth/principals.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import { AppException } from '../../errors/app.exception.js';
import type { User } from '../../users/user.entity.js';
import type { Patient, PatientFile } from '../patient.entities.js';
import { PatientActivityRepository } from '../patient-records.repositories.js';
import { PatientsRepository } from '../patients.repository.js';
import {
  type MedicalHistory,
  MedicalHistoryService,
} from './medical-history.service.js';
import type { NewActivity } from './patient-access.service.js';
import { PatientDoctorsService } from './patient-doctors.service.js';
import {
  type OpenedFile,
  PatientFilesService,
} from './patient-files.service.js';

export interface MyFile {
  patient: Patient;
  clinic: Clinic;
  place: Clinic;
  /** Those who follow the patient now. */
  doctors: User[];
}

/** What a patient sees on the website: the files linked to their account, for reading only. */
@Injectable()
export class MyFilesService {
  constructor(
    private readonly patients: PatientsRepository,
    private readonly activity: PatientActivityRepository,
    private readonly history: MedicalHistoryService,
    private readonly files: PatientFilesService,
    private readonly doctors: PatientDoctorsService,
    private readonly clinics: ClinicsService,
  ) {}

  async list(account: AuthPatient): Promise<MyFile[]> {
    const patients = await this.patients.findLinked(account.id);
    return Promise.all(
      patients.map(async (patient) => {
        const family = await this.clinics.familyOf(patient.mainClinicId);
        const following = await this.doctors.doctorsOf(patient);
        return {
          patient,
          clinic: family.find(({ id }) => id === patient.mainClinicId)!,
          place: family.find(({ id }) => id === patient.clinicId)!,
          doctors: following
            .filter(({ period, doctor }) => !period.endedAt && doctor)
            .map(({ doctor }) => doctor!),
        };
      }),
    );
  }

  async openHistory(account: AuthPatient, id: string): Promise<MedicalHistory> {
    const patient = await this.open(account, id, { action: 'historyOpened' });
    return this.history.historyOf(patient);
  }

  async listDocuments(
    account: AuthPatient,
    id: string,
    query: ListQueryDto,
  ): Promise<[PatientFile[], number]> {
    const patient = await this.open(account, id, { action: 'filesListed' });
    return this.files.listOf(patient, query, { forPatient: true });
  }

  async openDocument(
    account: AuthPatient,
    id: string,
    fileId: string,
    preview: boolean,
  ): Promise<OpenedFile> {
    const patient = await this.find(account, id);
    const file = await this.files.find(patient, fileId);
    if (file.isHidden || file.kind === 'consent') {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    const opened = await this.files.read(file, preview);
    await this.log(account, patient, {
      action: preview ? 'filePreviewed' : 'fileOpened',
      targetId: fileId,
    });
    return opened;
  }

  /** A file of the account, for whoever shows something of it: it is logged. */
  async open(
    account: AuthPatient,
    id: string,
    activity: NewActivity,
  ): Promise<Patient> {
    const patient = await this.find(account, id);
    await this.log(account, patient, activity);
    return patient;
  }

  private async find(account: AuthPatient, id: string): Promise<Patient> {
    const patient = await this.patients.findOneLinked(account.id, id);
    if (!patient) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return patient;
  }

  private async log(
    { id }: AuthPatient,
    patient: Patient,
    activity: NewActivity,
  ): Promise<void> {
    await this.activity.add(patient, { ...activity, accountId: id });
  }
}
