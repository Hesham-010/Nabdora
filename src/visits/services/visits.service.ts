import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { AuthPatient, AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import type { Patient, PatientFile } from '../../patients/patient.entities.js';
import { MyFilesService } from '../../patients/services/my-files.service.js';
import { PatientAccessService } from '../../patients/services/patient-access.service.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import {
  type FileData,
  PatientFilesService,
} from '../../patients/services/patient-files.service.js';
import { ServicesService } from '../../services/services/services.service.js';
import type { Day } from '../../time/cairo-time.js';
import type { User } from '../../users/user.entity.js';
import {
  type Visit,
  VisitMedication,
  VisitService,
} from '../visit.entities.js';
import { type VisitParts, VisitsRepository } from '../visits.repository.js';
import {
  type RecordDetails,
  RecordDetailsService,
} from './record-details.service.js';

export const visitList: ListConfig = {
  alias: 'visit',
  filters: {
    clinicId: { column: 'visit.clinicId', op: 'eq' },
    doctorId: { column: 'visit.doctorId', op: 'eq' },
    clinicSpecializationId: {
      column: 'visit.clinicSpecializationId',
      op: 'eq',
    },
    type: { column: 'visit.type', op: 'eq' },
    status: { column: 'visit.status', op: 'in' },
  },
  search: [],
  sort: { arrivedAt: 'visit.arrivedAt' },
  defaultSort: '-arrivedAt',
};

type Text = Pick<
  Visit,
  | 'type'
  | 'followUpOfId'
  | 'complaint'
  | 'systolic'
  | 'diastolic'
  | 'pulse'
  | 'temperature'
  | 'weightKg'
  | 'heightCm'
  | 'examination'
  | 'diagnosis'
  | 'isDiagnosisHidden'
  | 'instructions'
  | 'internalNotes'
>;

/** What the doctor writes. `medications` and `services` replace the whole list, except what a treatment plan wrote. */
export interface VisitChanges extends Partial<Text> {
  medications?: (Pick<VisitMedication, 'name'> &
    Partial<Pick<VisitMedication, 'dosage' | 'duration' | 'note'>>)[];
  services?: { serviceId: string; quantity: number; price?: number | null }[];
}

export interface VisitDetails extends RecordDetails<Visit>, VisitParts {
  /** Who wrote the addenda. */
  staff: Map<string | null, User>;
}

/** What was done in a visit, for its invoice. Nothing medical. */
export interface VisitToBill {
  visit: Visit;
  services: VisitService[];
}

export interface MyVisit extends RecordDetails<Visit> {
  medications: VisitMedication[];
}

/**
 * The medical part of a visit. Whoever may open the patient's file reads it
 * with `visits.view`, and only the doctor of the visit writes in it.
 */
@Injectable()
export class VisitsService {
  constructor(
    private readonly visits: VisitsRepository,
    private readonly details: RecordDetailsService,
    private readonly access: PatientAccessService,
    private readonly patients: PatientBookingsService,
    private readonly files: PatientFilesService,
    private readonly myFiles: MyFilesService,
    private readonly services: ServicesService,
    private readonly clinics: ClinicsService,
    private readonly dataSource: DataSource,
  ) {}

  async list(
    user: AuthUser,
    patientId: string,
    query: ListQueryDto,
  ): Promise<[RecordDetails<Visit>[], number]> {
    const patient = await this.access.open(user, patientId, {
      action: 'visitsListed',
    });
    const [rows, total] = await this.visits.listOf(
      patient,
      await this.clinics.familyIds(patient.mainClinicId),
      query,
      visitList,
    );
    return [await this.details.of(rows), total];
  }

  async get(user: AuthUser, id: string): Promise<VisitDetails> {
    const visit = await this.find(user, id);
    await this.access.open(user, visit.patientId, {
      action: 'visitOpened',
      targetId: id,
    });
    return this.whole(visit);
  }

  /** From now on the doctor follows the patient, whatever happens to the bookings. */
  async start(user: AuthUser, id: string): Promise<VisitDetails> {
    await this.write(user, id, 'waiting', async (manager, visit, patient) => {
      await this.visits.updateWith(manager, visit, {
        status: 'inProgress',
        startedAt: new Date(),
      });
      await this.patients.keepFollowing(manager, patient, user.id);
      await this.patients.log(manager, user, patient, {
        action: 'visitStarted',
        targetId: id,
      });
    });
    return this.whole(await this.find(user, id));
  }

  /** The screen saves as the doctor types, so it is not logged each time: only this doctor writes here, and only until the visit is closed. */
  async update(
    user: AuthUser,
    id: string,
    { medications, services, ...text }: VisitChanges,
  ): Promise<VisitDetails> {
    await this.write(user, id, 'inProgress', async (manager, visit) => {
      const type = text.type ?? visit.type;
      if (type === 'exam') {
        if (text.followUpOfId) {
          throw new AppException(HttpStatus.CONFLICT, 'NOT_A_FOLLOW_UP');
        }
        if (visit.followUpOfId) text.followUpOfId = null;
      } else if (text.followUpOfId) {
        if (text.followUpOfId === id) {
          throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
        }
        await this.assertStarted(
          visit.mainClinicId,
          visit.patientId,
          text.followUpOfId,
          manager,
        );
      }
      if (
        ((text.systolic ?? null) === null) !==
        ((text.diastolic ?? null) === null)
      ) {
        throw new AppException(HttpStatus.BAD_REQUEST, 'BLOOD_PRESSURE_PAIR');
      }
      await this.visits.updateWith(manager, visit, {
        ...text,
        updatedAt: new Date(),
      });
      if (medications) {
        await this.visits.replaceLines(
          manager,
          visit,
          VisitMedication,
          medications.map(({ name, dosage, duration, note }) => ({
            name,
            dosage: dosage ?? null,
            duration: duration ?? null,
            note: note ?? null,
          })),
        );
      }
      if (services) {
        await this.visits.replaceLines(
          manager,
          visit,
          VisitService,
          await this.linesOf(manager, visit, services),
        );
      }
    });
    return this.whole(await this.find(user, id));
  }

  // For the treatment plans and the dental modules.

  /** The caller checks who may see the patient. */
  findAll(mainClinicId: string, ids: string[]): Promise<Visit[]> {
    return this.visits.findAll(mainClinicId, ids);
  }

  /** A change by the doctor of the visit, while the patient is with them. */
  async writeOpen(
    user: AuthUser,
    id: string,
    change: (
      manager: EntityManager,
      visit: Visit,
      patient: Patient,
    ) => Promise<void>,
  ): Promise<VisitDetails> {
    await this.write(user, id, 'inProgress', change);
    return this.whole(await this.find(user, id));
  }

  /** The services done of treatment plans, in place of those before. What the doctor wrote stays. */
  async replaceStepServices(
    manager: EntityManager,
    visit: Visit,
    lines: Omit<VisitService, 'id' | 'clinicId' | 'visitId' | 'position'>[],
  ): Promise<void> {
    const { services } = await this.visits.partsOf(visit, manager);
    await this.visits.replaceLines(manager, visit, VisitService, [
      ...services.filter(({ stepId }) => !stepId).map(toCopy),
      ...lines,
    ]);
  }

  /** Closes it for ever. In a follow-up the complaint and the diagnosis are in the first exam. */
  async complete(user: AuthUser, id: string): Promise<VisitDetails> {
    await this.write(
      user,
      id,
      'inProgress',
      async (manager, visit, patient) => {
        if (visit.type === 'exam' && !(visit.complaint && visit.diagnosis)) {
          throw new AppException(HttpStatus.CONFLICT, 'VISIT_INCOMPLETE');
        }
        await this.visits.updateWith(manager, visit, {
          status: 'done',
          endedAt: new Date(),
        });
        await this.patients.log(manager, user, patient, {
          action: 'visitCompleted',
          targetId: id,
        });
      },
    );
    return this.whole(await this.find(user, id));
  }

  async addAddendum(
    user: AuthUser,
    id: string,
    body: string,
  ): Promise<VisitDetails> {
    await this.write(user, id, 'done', async (manager, visit, patient) => {
      await this.visits.addAddendum(manager, visit, {
        body,
        createdBy: user.id,
      });
      await this.patients.log(manager, user, patient, {
        action: 'visitAddendumAdded',
        targetId: id,
      });
    });
    return this.whole(await this.find(user, id));
  }

  /** The doctor told the patient, so the website may show it now. */
  async setDiagnosisHidden(
    user: AuthUser,
    id: string,
    isDiagnosisHidden: boolean,
  ): Promise<void> {
    await this.write(user, id, 'done', async (manager, visit, patient) => {
      await this.visits.updateWith(manager, visit, { isDiagnosisHidden });
      await this.patients.log(manager, user, patient, {
        action: 'visitUpdated',
        fields: ['isDiagnosisHidden'],
        targetId: id,
      });
    });
  }

  /** An x-ray of the visit, stored as every other file of the patient. */
  async addFile(
    user: AuthUser,
    id: string,
    data: FileData,
    upload: Buffer | undefined,
  ): Promise<PatientFile> {
    const visit = await this.find(user, id);
    if (visit.status !== 'inProgress' && visit.status !== 'done') {
      throw new AppException(HttpStatus.CONFLICT, 'VISIT_CLOSED');
    }
    return this.files.add(
      user,
      visit.patientId,
      { ...data, visitId: id },
      upload,
    );
  }

  // For the payments module. Its caller checks who may see the place or the patient.

  /** With a manager, it also locks the visit until the transaction ends. */
  async findToBill(
    mainClinicId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<VisitToBill | null> {
    const visit = await this.visits.findIn(mainClinicId, id, manager);
    if (!visit || visit.status === 'voided') return null;
    return { visit, services: await this.visits.servicesOf([visit], manager) };
  }

  async listToBill(
    mainClinicId: string,
    places: string[],
    from: Day,
    before: Day,
  ): Promise<VisitToBill[]> {
    const visits = await this.visits.listDone(
      mainClinicId,
      places,
      from,
      before,
    );
    const services = await this.visits.servicesOf(visits);
    return visits.map((visit) => ({
      visit,
      services: services.filter(({ visitId }) => visitId === visit.id),
    }));
  }

  /** Of these visits, those that did not take place. */
  missedAmong(mainClinicId: string, ids: string[]): Promise<Set<string>> {
    return this.visits.missedAmong(mainClinicId, ids);
  }

  // For the appointments module.

  /** Checks that a follow-up can follow this visit: the doctor saw this patient in it. */
  async assertStarted(
    mainClinicId: string,
    patientId: string,
    id: string,
    manager?: EntityManager,
  ): Promise<void> {
    const visit = await this.visits.findIn(mainClinicId, id, manager);
    if (visit?.patientId !== patientId || !visit.startedAt) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
  }

  /** Whether a doctor has written in the file of this patient. */
  hasStarted(patient: Patient, manager: EntityManager): Promise<boolean> {
    return this.visits.hasStarted(patient, manager);
  }

  /** What the patient sees on the website: the closed ones only. */
  async listMine(
    account: AuthPatient,
    patientId: string,
    query: ListQueryDto,
  ): Promise<[MyVisit[], number]> {
    const patient = await this.myFiles.open(account, patientId, {
      action: 'visitsListed',
    });
    const [rows, total] = await this.visits.listOf(
      patient,
      await this.clinics.familyIds(patient.mainClinicId),
      query,
      visitList,
      { forPatient: true },
    );
    const medications = await this.visits.medicationsOf(rows);
    return [
      (await this.details.of(rows)).map((details) => ({
        ...details,
        medications: medications.filter(
          ({ visitId }) => visitId === details.row.id,
        ),
      })),
      total,
    ];
  }

  /**
   * Keeps the names and the price a line already has, so a price that changed
   * or a service that stopped does not touch a visit that has it.
   */
  private async linesOf(
    manager: EntityManager,
    visit: Visit,
    wanted: NonNullable<VisitChanges['services']>,
  ) {
    const { services: old } = await this.visits.partsOf(visit, manager);
    const offered = await this.services.findAll(
      visit.mainClinicId,
      wanted.map(({ serviceId }) => serviceId),
      manager,
    );
    const lines = [];
    for (const { serviceId, quantity, price } of wanted) {
      const line = old.find(
        (one) => one.serviceId === serviceId && !one.stepId,
      );
      if (!line) {
        await this.services.assertAvailable(
          visit.mainClinicId,
          visit.clinicSpecializationId,
          serviceId,
          { manager },
        );
      }
      const service = offered.find(({ id }) => id === serviceId)!;
      // A fixed price is the clinic's: a discount belongs to the invoice.
      // The start of a price that starts from an amount is not the doctor's price yet.
      const offer = service.priceType === 'fixed' ? service.price : null;
      const own = line ? line.price : offer;
      if (service.priceType === 'fixed' && (price ?? own) !== own) {
        throw new AppException(HttpStatus.CONFLICT, 'PRICE_IS_FIXED');
      }
      const { nameAr, nameEn } = line ?? service;
      lines.push({
        serviceId,
        quantity,
        nameAr,
        nameEn,
        price:
          price === undefined || service.priceType === 'fixed' ? own : price,
        stepId: null,
      });
    }
    return [...lines, ...old.filter(({ stepId }) => stepId).map(toCopy)];
  }

  /** Anyone else answers as if it does not exist. */
  private async find(user: AuthUser, id: string): Promise<Visit> {
    const visit = await this.visits.findIn(user.roleClinicIds[0], id);
    if (!visit || visit.status === 'voided') {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    await this.access.open(user, visit.patientId);
    return visit;
  }

  /**
   * One change by the doctor of the visit. A transfer of the patient meanwhile
   * does not stop the doctor from finishing: the visit is theirs.
   */
  private async write(
    user: AuthUser,
    id: string,
    status: Visit['status'],
    change: (
      manager: EntityManager,
      visit: Visit,
      patient: Patient,
    ) => Promise<void>,
  ): Promise<void> {
    const { doctorId, patientId, mainClinicId } = await this.find(user, id);
    if (doctorId !== user.id) {
      throw new AppException(HttpStatus.FORBIDDEN, 'NOT_YOUR_VISIT');
    }
    await this.dataSource.transaction(async (manager) => {
      const patient = await this.patients.lock(
        manager,
        mainClinicId,
        patientId,
      );
      const visit = await this.visits.findIn(mainClinicId, id, manager);
      if (visit?.status !== status || visit.patientId !== patientId) {
        throw new AppException(HttpStatus.CONFLICT, 'VISIT_CLOSED');
      }
      await change(manager, visit, patient);
    });
  }

  private async whole(visit: Visit): Promise<VisitDetails> {
    const [details] = await this.details.of([visit]);
    const parts = await this.visits.partsOf(visit);
    return {
      ...details,
      ...parts,
      staff: await this.access.staffOf(
        visit.mainClinicId,
        parts.addenda.map(({ createdBy }) => createdBy),
      ),
    };
  }
}

/** A line as it is, for the list that takes the place of the old one. */
const toCopy = ({
  serviceId,
  nameAr,
  nameEn,
  quantity,
  price,
  stepId,
}: VisitService) => ({ serviceId, nameAr, nameEn, quantity, price, stepId });
