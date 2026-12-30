import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import {
  isActive,
  type MedicalProfile,
  type Patient,
} from '../patient.entities.js';
import {
  MedicalItemsRepository,
  MedicalProfilesRepository,
  PatientAccountLinksRepository,
  PatientConsentsRepository,
  PatientDoctorsRepository,
  PatientFilesRepository,
} from '../patient-records.repositories.js';
import { PatientsRepository } from '../patients.repository.js';
import { PatientAccessService } from './patient-access.service.js';

/** A table with rows of patients. */
interface PatientTable {
  moveAll(manager: EntityManager, from: Patient, to: Patient): Promise<void>;
}

/** Moves everything in a duplicate file to the right one. It cannot be undone. */
@Injectable()
export class PatientMergeService {
  private readonly tables: PatientTable[];

  constructor(
    private readonly patients: PatientsRepository,
    private readonly profiles: MedicalProfilesRepository,
    private readonly items: MedicalItemsRepository,
    files: PatientFilesRepository,
    consents: PatientConsentsRepository,
    doctors: PatientDoctorsRepository,
    links: PatientAccountLinksRepository,
    private readonly access: PatientAccessService,
  ) {
    this.tables = [items, files, consents, doctors, links];
  }

  /** For the modules that depend on this one: each adds its own tables when it starts. */
  addTable(table: PatientTable): void {
    this.tables.push(table);
  }

  /** `id` stays, and `duplicateId` is archived and points to it. */
  async merge(user: AuthUser, id: string, duplicateId: string): Promise<void> {
    if (id === duplicateId) {
      throw new AppException(HttpStatus.CONFLICT, 'CANNOT_MERGE_SELF');
    }
    await this.access.change(user, id, async (manager, patient, scope) => {
      const duplicate = await this.patients.findVisible(
        scope,
        duplicateId,
        manager,
      );
      if (!duplicate) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
      await this.access.assertChangeable(scope, duplicate, manager);
      if (duplicate.mergedIntoId) {
        throw new AppException(HttpStatus.CONFLICT, 'PATIENT_MERGED');
      }
      // Its own profile stays with it, so a value that lost to the other file's is still there.
      await this.mergeProfiles(manager, duplicate, patient);
      for (const table of this.tables) {
        await table.moveAll(manager, duplicate, patient);
      }
      await this.patients.updateWith(manager, duplicate, {
        archivedAt: duplicate.archivedAt ?? new Date(),
        mergedIntoId: id,
      });
      await this.access.log(manager, user, duplicate, {
        action: 'merged',
        targetId: id,
      });
      return [null, { action: 'merged', targetId: duplicateId }];
    });
  }

  /** Fills what the kept file does not say, and never changes what it says. */
  private async mergeProfiles(
    manager: EntityManager,
    from: Patient,
    to: Patient,
  ): Promise<void> {
    const source = await this.profiles.findOneFor(from, manager);
    if (!source) return;
    const target = await this.profiles.findOneFor(to, manager);
    const active = [
      ...(await this.items.findOf(from, {}, manager)),
      ...(await this.items.findOf(to, {}, manager)),
    ].filter(isActive);
    const pregnancy: Partial<MedicalProfile> =
      target && target.isPregnant !== null ? target : source;
    await this.profiles.save(manager, to, {
      bloodType: target?.bloodType ?? source.bloodType,
      smoking: target?.smoking ?? source.smoking,
      isPregnant: pregnancy.isPregnant,
      pregnancyConfirmedOn: pregnancy.pregnancyConfirmedOn,
      notes: [target?.notes, source.notes].filter(Boolean).join('\n') || null,
      noneSections: [
        ...new Set([...(target?.noneSections ?? []), ...source.noneSections]),
      ].filter((section) => active.every((item) => item.section !== section)),
    });
  }
}
