import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  In,
  type QueryDeepPartialEntity,
  Repository,
  type SelectQueryBuilder,
} from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import type { PatientScope } from './patient-scope.js';
import { Patient } from './patient.entities.js';

/** Everyone in the places the user sees, and whoever they follow or followed, wherever the patient is now. */
const VISIBLE = `(patient.clinicId = ANY(:places) OR EXISTS (
  SELECT 1 FROM patient_doctors follower
  WHERE follower.patient_id = patient.id AND follower.user_id = :userId))`;

const LINKED = `EXISTS (
  SELECT 1 FROM patient_account_links link
  WHERE link.patient_id = patient.id AND link.account_id = :accountId)`;

@Injectable()
export class PatientsRepository extends BaseRepository<Patient> {
  constructor(@InjectRepository(Patient) repository: Repository<Patient>) {
    super(repository);
  }

  listVisible(
    scope: PatientScope,
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[Patient[], number]> {
    return buildListQuery(
      this.repository,
      scope.family.map(({ id }) => id),
      query,
      config,
    )
      .andWhere(VISIBLE, { places: scope.places, userId: scope.userId })
      .getManyAndCount();
  }

  /** With a manager, it also locks the patient until the transaction ends. */
  findVisible(
    scope: PatientScope,
    id: string,
    manager?: EntityManager,
  ): Promise<Patient | null> {
    return this.one(scope.mainClinicId, id, manager)
      .andWhere(VISIBLE, { places: scope.places, userId: scope.userId })
      .getOne();
  }

  /** Whoever sees them or not: for a transfer only. */
  lock(
    manager: EntityManager,
    mainClinicId: string,
    id: string,
  ): Promise<Patient | null> {
    return this.one(mainClinicId, id, manager).getOne();
  }

  /** Files of the clinic with the same name and one of these phones. */
  findTwins(
    manager: EntityManager,
    mainClinicId: string,
    name: string,
    phones: string[],
  ): Promise<Patient[]> {
    return manager
      .createQueryBuilder(Patient, 'patient')
      .where('patient.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('patient.mergedIntoId IS NULL')
      .andWhere('search_normalize(patient.name) = search_normalize(:name)', {
        name,
      })
      .andWhere(
        `(patient.phone = ANY(:phones) OR patient.secondPhone = ANY(:phones)
          OR patient.guardianPhone = ANY(:phones))`,
        { phones },
      )
      .getMany();
  }

  /** By the whole phone or the file number, in any branch. */
  lookUp(
    mainClinicId: string,
    { phone, fileNumber }: { phone?: string; fileNumber?: number },
  ): Promise<Patient[]> {
    const query = this.repository
      .createQueryBuilder('patient')
      .where('patient.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('patient.archivedAt IS NULL')
      .orderBy('patient.fileNumber');
    return (
      phone
        ? query.andWhere(
            ':phone IN (patient.phone, patient.secondPhone, patient.guardianPhone)',
            { phone },
          )
        : query.andWhere('patient.fileNumber = :fileNumber', { fileNumber })
    ).getMany();
  }

  /** What a website account sees, in every clinic. */
  findLinked(accountId: string): Promise<Patient[]> {
    return this.repository
      .createQueryBuilder('patient')
      .where(LINKED, { accountId })
      .andWhere('patient.archivedAt IS NULL')
      .orderBy('patient.createdAt')
      .addOrderBy('patient.id')
      .getMany();
  }

  findOneLinked(accountId: string, id: string): Promise<Patient | null> {
    return this.repository
      .createQueryBuilder('patient')
      .where('patient.id = :id', { id })
      .andWhere('patient.archivedAt IS NULL')
      .andWhere(LINKED, { accountId })
      .getOne();
  }

  /** A file of this clinic that the account is linked to: by its id, or the person's name and birth date. Locks it. */
  findOwn(
    manager: EntityManager,
    accountId: string,
    mainClinicId: string,
    who: { id: string } | Pick<Patient, 'name' | 'birthDate'>,
  ): Promise<Patient | null> {
    const query = manager
      .createQueryBuilder(Patient, 'patient')
      .where('patient.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere('patient.archivedAt IS NULL')
      .andWhere(LINKED, { accountId })
      .orderBy('patient.fileNumber')
      .setLock('for_no_key_update');
    return (
      'id' in who
        ? query.andWhere('patient.id = :id', who)
        : query
            .andWhere(
              'search_normalize(patient.name) = search_normalize(:name)',
              { name: who.name },
            )
            .andWhere('patient.birthDate = :birthDate', {
              birthDate: who.birthDate,
            })
    ).getOne();
  }

  /** Whoever sees them or not, the archived ones too. */
  findAll(mainClinicId: string, ids: string[]): Promise<Patient[]> {
    return this.repository.findBy({ id: In(ids), mainClinicId });
  }

  async insertWith(
    manager: EntityManager,
    data: Partial<Patient>,
  ): Promise<Patient> {
    const patient = manager.create(Patient, data);
    await manager.insert(Patient, patient);
    return patient;
  }

  async updateWith(
    manager: EntityManager,
    { id, mainClinicId }: Patient,
    changes: QueryDeepPartialEntity<Patient>,
  ): Promise<void> {
    await manager.update(Patient, { id, mainClinicId }, changes);
  }

  private one(
    mainClinicId: string,
    id: string,
    manager?: EntityManager,
  ): SelectQueryBuilder<Patient> {
    const query = (manager ?? this.repository.manager)
      .createQueryBuilder(Patient, 'patient')
      .where('patient.id = :id', { id })
      .andWhere('patient.mainClinicId = :mainClinicId', { mainClinicId });
    return manager ? query.setLock('for_no_key_update') : query;
  }
}
