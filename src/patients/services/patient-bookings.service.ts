import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuthPatient, AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { AppException } from '../../errors/app.exception.js';
import type { PatientAccount } from '../../patient-accounts/patient-account.entity.js';
import { PatientAccountsService } from '../../patient-accounts/services/patient-accounts.service.js';
import type { Patient } from '../patient.entities.js';
import {
  PatientAccountLinksRepository,
  PatientActivityRepository,
  PatientDoctorsRepository,
} from '../patient-records.repositories.js';
import { PatientsRepository } from '../patients.repository.js';
import type { NewActivity } from './patient-access.service.js';
import { assertValid, type PatientData } from './patients.service.js';

/** The patient a website booking is for: a file the account has in the clinic, or a new person. */
export type BookedPerson = { id: string } | PatientData;

/**
 * What a booking needs of a patient. Its caller has checked that whoever asks
 * may see the booking, and passes the main clinic of it.
 */
@Injectable()
export class PatientBookingsService {
  constructor(
    private readonly patients: PatientsRepository,
    private readonly doctors: PatientDoctorsRepository,
    private readonly links: PatientAccountLinksRepository,
    private readonly activity: PatientActivityRepository,
    private readonly accounts: PatientAccountsService,
    private readonly clinics: ClinicsService,
  ) {}

  /** Two changes to one patient wait for each other. */
  async lock(
    manager: EntityManager,
    mainClinicId: string,
    id: string,
  ): Promise<Patient> {
    const patient = await this.patients.lock(manager, mainClinicId, id);
    if (!patient) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return patient;
  }

  /**
   * The file a website booking goes to, locked. The first booking of a person
   * makes it and links it. It never tells that the clinic knows the same name
   * and phone: anyone could have typed them. The staff decide when the patient arrives.
   */
  async fileFor(
    manager: EntityManager,
    account: AuthPatient,
    place: { clinicId: string; mainClinicId: string },
    person: BookedPerson,
  ): Promise<Patient> {
    const { mainClinicId, clinicId } = place;
    const find = () =>
      this.patients.findOwn(manager, account.id, mainClinicId, person);
    const own = await find();
    if (own) return own;
    if ('id' in person) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    assertValid(person);
    const fileNumber = await this.clinics.nextPatientNumber(
      manager,
      mainClinicId,
    );
    const patient = await this.patients.insertWith(manager, {
      ...person,
      clinicId,
      mainClinicId,
      firstClinicId: clinicId,
      fileNumber,
    });
    await this.links.insertFor(manager, patient, { accountId: account.id });
    await this.log(manager, account, patient, {
      action: 'created',
      toClinicId: clinicId,
    });
    return patient;
  }

  /** The booked doctor sees the file. */
  follow(
    manager: EntityManager,
    patient: Patient,
    doctorId: string,
  ): Promise<void> {
    return this.doctors.followForBooking(manager, patient, doctorId);
  }

  /** The booking ended without a visit: the file closes to a doctor who saw it for that only. */
  release(
    manager: EntityManager,
    patient: Patient,
    doctorId: string,
  ): Promise<void> {
    return this.doctors.releaseBooking(manager, patient, doctorId);
  }

  /** The doctor saw the patient, so the file stays open to them whatever happens to the bookings. */
  async keepFollowing(
    manager: EntityManager,
    patient: Patient,
    doctorId: string,
  ): Promise<void> {
    if (
      !(await this.doctors.keepFollowing(manager, patient, doctorId)) &&
      !(await this.doctors.isCurrent(patient, doctorId, manager))
    ) {
      await this.doctors.insertFor(manager, patient, { userId: doctorId });
    }
  }

  async log(
    manager: EntityManager,
    by: AuthUser | AuthPatient,
    patient: Patient,
    activity: NewActivity,
  ): Promise<void> {
    await this.activity.add(
      patient,
      {
        ...activity,
        ...(by.kind === 'user' ? { userId: by.id } : { accountId: by.id }),
      },
      manager,
    );
  }

  /** For the names in a list of bookings, by id. */
  async findAll(
    mainClinicId: string,
    ids: string[],
  ): Promise<Map<string, Patient>> {
    const patients = await this.patients.findAll(mainClinicId, ids);
    return new Map(patients.map((patient) => [patient.id, patient]));
  }

  /** The files an account sees on the website, in every clinic. */
  linkedTo(accountId: string): Promise<Patient[]> {
    return this.patients.findLinked(accountId);
  }

  async accountsOf(patient: Patient): Promise<PatientAccount[]> {
    const links = await this.links.findOf(patient, { createdAt: 'ASC' });
    return this.accounts.findByIds(links.map(({ accountId }) => accountId));
  }
}
