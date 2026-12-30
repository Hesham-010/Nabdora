import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, IsNull, Not, Repository } from 'typeorm';
import {
  MedicalItem,
  MedicalProfile,
  type Patient,
  PatientAccountLink,
  PatientActivity,
  PatientConsent,
  PatientDoctor,
  PatientFile,
} from './patient.entities.js';
import { PatientRecordsRepository } from './patient-records.repository.js';

@Injectable()
export class PatientDoctorsRepository extends PatientRecordsRepository<PatientDoctor> {
  constructor(
    @InjectRepository(PatientDoctor) repository: Repository<PatientDoctor>,
  ) {
    super(repository);
  }

  isCurrent(
    patient: Patient,
    userId: string,
    manager: EntityManager = this.repository.manager,
  ): Promise<boolean> {
    return manager.existsBy(PatientDoctor, {
      ...this.of(patient),
      userId,
      endedAt: IsNull(),
    });
  }

  /** Every period of this doctor. Returns false when there is none. */
  async removeDoctor(
    manager: EntityManager,
    patient: Patient,
    userId: string,
  ): Promise<boolean> {
    const { affected } = await manager.delete(PatientDoctor, {
      ...this.of(patient),
      userId,
    });
    return Boolean(affected);
  }

  /** Returns false when the doctor does not follow the patient now. */
  async end(
    manager: EntityManager,
    patient: Patient,
    userId: string,
  ): Promise<boolean> {
    const { affected } = await manager.update(
      PatientDoctor,
      { ...this.of(patient), userId, endedAt: IsNull() },
      { endedAt: new Date() },
    );
    return Boolean(affected);
  }

  /** Until the booking ends, unless the doctor follows the patient already. */
  async followForBooking(
    manager: EntityManager,
    patient: Patient,
    userId: string,
  ): Promise<void> {
    if (!(await this.isCurrent(patient, userId, manager))) {
      await this.insertFor(manager, patient, { userId, openBookings: 1 });
      return;
    }
    // Adding 1 to null leaves null.
    await manager.increment(
      PatientDoctor,
      { ...this.of(patient), userId, endedAt: IsNull() },
      'openBookings',
      1,
    );
  }

  /** The end of a booking that never became a visit. The last one closes the file to the doctor. */
  async releaseBooking(
    manager: EntityManager,
    patient: Patient,
    userId: string,
  ): Promise<void> {
    // The period may have ended meanwhile, with a transfer.
    const [period] = await manager.find(PatientDoctor, {
      where: { ...this.of(patient), userId, openBookings: Not(IsNull()) },
      order: { endedAt: { direction: 'DESC', nulls: 'FIRST' } },
      take: 1,
    });
    if (!period) return;
    if (period.openBookings === 1) {
      await manager.delete(PatientDoctor, { id: period.id });
    } else {
      await manager.decrement(
        PatientDoctor,
        { id: period.id },
        'openBookings',
        1,
      );
    }
  }

  /** Whatever happens to the bookings from now on. Returns false when it was so before, or the doctor does not follow the patient. */
  async keepFollowing(
    manager: EntityManager,
    patient: Patient,
    userId: string,
  ): Promise<boolean> {
    const { affected } = await manager.update(
      PatientDoctor,
      {
        ...this.of(patient),
        userId,
        endedAt: IsNull(),
        openBookings: Not(IsNull()),
      },
      { openBookings: null },
    );
    return Boolean(affected);
  }

  /** A doctor who follows both files now keeps the row of `to`, from the earlier start. */
  override async moveAll(
    manager: EntityManager,
    from: Patient,
    to: Patient,
  ): Promise<void> {
    await manager.query(
      `WITH same AS (
         DELETE FROM patient_doctors gone USING patient_doctors kept
         WHERE gone.patient_id = $1 AND kept.patient_id = $2 AND gone.user_id = kept.user_id
           AND gone.ended_at IS NULL AND kept.ended_at IS NULL
         RETURNING kept.id, gone.started_at, gone.open_bookings
       )
       UPDATE patient_doctors SET started_at = least(patient_doctors.started_at, same.started_at),
         open_bookings = patient_doctors.open_bookings + same.open_bookings
       FROM same WHERE patient_doctors.id = same.id`,
      [from.id, to.id],
    );
    await super.moveAll(manager, from, to);
  }
}

@Injectable()
export class PatientAccountLinksRepository extends PatientRecordsRepository<PatientAccountLink> {
  constructor(
    @InjectRepository(PatientAccountLink)
    repository: Repository<PatientAccountLink>,
  ) {
    super(repository);
  }

  async detach(
    manager: EntityManager,
    patient: Patient,
    accountId: string,
  ): Promise<boolean> {
    const { affected } = await manager.delete(PatientAccountLink, {
      ...this.of(patient),
      accountId,
    });
    return Boolean(affected);
  }

  override async moveAll(
    manager: EntityManager,
    from: Patient,
    to: Patient,
  ): Promise<void> {
    await manager.query(
      `DELETE FROM patient_account_links gone USING patient_account_links kept
       WHERE gone.patient_id = $1 AND kept.patient_id = $2 AND gone.account_id = kept.account_id`,
      [from.id, to.id],
    );
    await super.moveAll(manager, from, to);
  }
}

@Injectable()
export class MedicalProfilesRepository extends PatientRecordsRepository<MedicalProfile> {
  constructor(
    @InjectRepository(MedicalProfile) repository: Repository<MedicalProfile>,
  ) {
    super(repository);
  }

  async findOneFor(
    patient: Patient,
    manager?: EntityManager,
  ): Promise<MedicalProfile | null> {
    return (await this.findOf(patient, {}, manager))[0] ?? null;
  }

  /** The caller holds the patient's lock, so nobody else adds the first row meanwhile. */
  async save(
    manager: EntityManager,
    patient: Patient,
    changes: Partial<MedicalProfile>,
  ): Promise<void> {
    const profile = await this.findOneFor(patient, manager);
    if (profile) await this.updateOf(manager, patient, profile.id, changes);
    else await this.insertFor(manager, patient, changes);
  }
}

@Injectable()
export class MedicalItemsRepository extends PatientRecordsRepository<MedicalItem> {
  constructor(
    @InjectRepository(MedicalItem) repository: Repository<MedicalItem>,
  ) {
    super(repository);
  }
}

@Injectable()
export class PatientFilesRepository extends PatientRecordsRepository<PatientFile> {
  constructor(
    @InjectRepository(PatientFile) repository: Repository<PatientFile>,
  ) {
    super(repository);
  }

  /** Of a whole clinic, with the deleted files: they stay in the storage. */
  async storedBytes(mainClinicId: string): Promise<number> {
    const row = await this.repository
      .createQueryBuilder('file')
      .withDeleted()
      .select('coalesce(sum(file.sizeBytes), 0)', 'bytes')
      .where('file.clinicId = :mainClinicId', { mainClinicId })
      .getRawOne<{ bytes: string }>();
    return Number(row!.bytes);
  }
}

@Injectable()
export class PatientConsentsRepository extends PatientRecordsRepository<PatientConsent> {
  constructor(
    @InjectRepository(PatientConsent) repository: Repository<PatientConsent>,
  ) {
    super(repository);
  }

  hasValid(patient: Patient): Promise<boolean> {
    return this.repository.existsBy({
      ...this.of(patient),
      withdrawnAt: IsNull(),
    });
  }
}

@Injectable()
export class PatientActivityRepository extends PatientRecordsRepository<PatientActivity> {
  constructor(
    @InjectRepository(PatientActivity)
    repository: Repository<PatientActivity>,
  ) {
    super(repository);
  }

  /** Whether the first booking on the website made this file, and not the staff. */
  isFromWebsite(patient: Patient, manager: EntityManager): Promise<boolean> {
    return manager.existsBy(PatientActivity, {
      ...this.of(patient),
      action: 'created',
      accountId: Not(IsNull()),
    });
  }

  add(
    patient: Patient,
    data: Partial<PatientActivity>,
    manager: EntityManager = this.repository.manager,
  ): Promise<PatientActivity> {
    return this.insertFor(manager, patient, data);
  }
}
