import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import type { Patient } from '../../patients/patient.entities.js';
import { PatientAccessService } from '../../patients/services/patient-access.service.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import {
  type PlannedStep,
  PlanStepsService,
} from '../../treatment-plans/services/plan-steps.service.js';
import type { PlanStep } from '../../treatment-plans/treatment-plan.entities.js';
import type { User } from '../../users/user.entity.js';
import { VisitsService } from '../../visits/services/visits.service.js';
import type { Visit } from '../../visits/visit.entities.js';
import {
  conflictsOf,
  type EffectKind,
  isAbsent,
  isEffect,
  isWellFormed,
  type RecordKind,
  replacedBy,
  stageOf,
  type Surface,
} from '../chart.js';
import type { CloseReason, DentalRecord } from '../dental.entities.js';
import { DentalRepository } from '../dental.repository.js';
import { ServiceEffectsService } from './service-effects.service.js';

export interface NewRecord {
  kind: RecordKind;
  teeth: number[];
  /** For a bridge. A plan leaves it out, and the missing teeth are the false ones. */
  pontics?: number[];
  surfaces?: Surface[];
  grade?: number | null;
  isHere?: boolean | null;
  note?: string | null;
  stepId?: string | null;
}

export interface Closing {
  recordId: string;
  reason: Exclude<CloseReason, 'replaced'>;
  note?: string | null;
}

export interface RecordsDetails {
  records: DentalRecord[];
  visits: Map<string | null, Visit>;
  staff: Map<string | null, User>;
}

export interface Chart extends RecordsDetails {
  conflicts: number[];
  /** The steps of plans that are not done. Null without `treatmentPlans.view`. */
  planned: (PlannedStep & { effect: EffectKind | null })[] | null;
}

/** The teeth of a patient, now and before. Only the doctor of an open dental visit writes, and the plan for them. */
@Injectable()
export class DentalChartService {
  constructor(
    private readonly dental: DentalRepository,
    private readonly effects: ServiceEffectsService,
    private readonly steps: PlanStepsService,
    private readonly visits: VisitsService,
    private readonly access: PatientAccessService,
    private readonly patients: PatientBookingsService,
  ) {}

  /** What is true now. */
  async get(user: AuthUser, patientId: string): Promise<Chart> {
    return this.chartOf(
      user,
      await this.access.open(user, patientId, { action: 'chartOpened' }),
    );
  }

  /** Everything that was ever recorded of one tooth, the newest first. */
  async history(
    user: AuthUser,
    patientId: string,
    tooth: number,
  ): Promise<RecordsDetails> {
    const patient = await this.access.open(user, patientId, {
      action: 'chartOpened',
    });
    const records = await this.dental.findOf(patient);
    return this.named(
      patient,
      records.filter(({ teeth }) => teeth.includes(tooth)).reverse(),
    );
  }

  /** Everything the doctor recorded by hand in this visit, in place of what it said before. */
  async record(
    user: AuthUser,
    visitId: string,
    { records, closed }: { records: NewRecord[]; closed: Closing[] },
  ): Promise<Chart> {
    const [mainClinicId] = user.roleClinicIds;
    // Before the transaction, which uses its own connection only.
    const [found] = await this.visits.findAll(mainClinicId, [visitId]);
    if (!found) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    for (const { kind, teeth, surfaces = [], pontics = [] } of records) {
      // A bridge stands on at least one real tooth or implant.
      const isBridge =
        pontics.length < teeth.length &&
        pontics.every((tooth) => teeth.includes(tooth));
      if (
        !isWellFormed({ kind, teeth, surfaces }) ||
        (kind === 'bridge' && !isBridge)
      ) {
        throw new AppException(HttpStatus.BAD_REQUEST, 'TOOTH_INVALID');
      }
    }
    await this.effects.assertDental(mainClinicId, found.clinicSpecializationId);
    const { row } = await this.visits.writeOpen(
      user,
      visitId,
      async (manager, visit, patient) => {
        await this.rebuild(manager, visit, patient, {
          byHand: { records, closed },
        });
        await this.patients.log(manager, user, patient, {
          action: 'visitUpdated',
          fields: ['dentalRecords'],
          targetId: visitId,
        });
      },
    );
    return this.chartOf(user, await this.access.open(user, row.patientId));
  }

  /** The steps of plans that this visit finished: each does to the tooth what its service does. */
  async applySteps(
    manager: EntityManager,
    visit: Visit,
    patient: Patient,
    finished: PlanStep[],
  ): Promise<void> {
    const effects = await this.dental.effectsOf(
      visit.mainClinicId,
      finished.map(({ serviceId }) => serviceId),
      manager,
    );
    await this.rebuild(manager, visit, patient, {
      steps: finished.flatMap(({ id, serviceId, teeth, surfaces }) => {
        const kind = effects.find((one) => one.serviceId === serviceId)?.effect;
        const sides = surfaces as Surface[];
        // The effect was chosen after the patient accepted: the doctor records it by hand.
        if (!kind || !isWellFormed({ kind, teeth, surfaces: sides })) return [];
        return [{ kind, teeth, surfaces: sides, isHere: true, stepId: id }];
      }),
    });
  }

  /**
   * Undoes what this visit did and does it again, with a new part and the rest
   * as it was. So taking something back also takes back what it had closed.
   * With the patient locked.
   */
  private async rebuild(
    manager: EntityManager,
    visit: Visit,
    patient: Patient,
    sent: {
      byHand?: { records: NewRecord[]; closed: Closing[] };
      steps?: NewRecord[];
    },
  ): Promise<void> {
    const all = await this.dental.findOf(patient, manager);
    const mine = all.filter(({ visitId }) => visitId === visit.id);
    const closedHere = (one: DentalRecord) => one.closedVisitId === visit.id;
    const byHand = sent.byHand ?? {
      records: mine.filter(({ stepId }) => !stepId),
      closed: all
        .filter(
          (one) =>
            one.visitId !== visit.id &&
            closedHere(one) &&
            one.closeReason !== 'replaced',
        )
        .map(({ id, closeReason, closeNote }) => ({
          recordId: id,
          reason: closeReason as Closing['reason'],
          note: closeNote,
        })),
    };
    const steps =
      sent.steps ??
      mine
        .filter(({ stepId }) => stepId)
        // Worked out again: the doctor may have just recorded that a tooth is missing.
        .map((one): NewRecord => ({ ...one, pontics: undefined }));
    const wanted = [...byHand.records, ...steps].sort(
      (a, b) =>
        stageOf({ kind: a.kind, isHere: a.isHere ?? null }) -
        stageOf({ kind: b.kind, isHere: b.isHere ?? null }),
    );
    if (mine.length + wanted.length + byHand.closed.length === 0) {
      if (!all.some(closedHere)) return;
    }

    const busy = await this.dental.busyTeeth(manager, visit);
    const touch = (teeth: number[]) => {
      const tooth = teeth.find((one) => busy.has(one));
      if (tooth !== undefined) {
        throw new AppException(HttpStatus.CONFLICT, 'TOOTH_BUSY', { tooth });
      }
    };
    await this.dental.undo(manager, visit);
    let open = all.filter(
      (one) =>
        one.visitId !== visit.id && (!one.closedVisitId || closedHere(one)),
    );
    const old = new Set(open);
    const added: DentalRecord[] = [];
    const close = (
      record: DentalRecord,
      closeReason: CloseReason,
      closeNote: string | null,
    ) => {
      touch(record.teeth);
      Object.assign(record, {
        closedVisitId: visit.id,
        closeReason,
        closeNote,
      });
      open = open.filter((one) => one !== record);
    };

    for (const { recordId, reason, note } of byHand.closed) {
      const record = open.find(({ id }) => id === recordId);
      if (!record) throw new AppException(HttpStatus.CONFLICT, 'CHART_CHANGED');
      close(record, reason, note ?? null);
    }
    for (const one of wanted) {
      touch(one.teeth);
      const row = {
        id: randomUUID(),
        clinicId: visit.mainClinicId,
        patientId: patient.id,
        visitId: visit.id,
        position: added.length,
        kind: one.kind,
        teeth: one.teeth,
        pontics:
          one.kind === 'bridge'
            ? (one.pontics ??
              one.teeth.filter((tooth) => isAbsent(open, tooth)))
            : [],
        surfaces: one.surfaces ?? [],
        grade: one.kind === 'mobility' ? (one.grade ?? null) : null,
        isHere: isEffect(one.kind) ? (one.isHere ?? null) : null,
        note: one.note ?? null,
        stepId: one.stepId ?? null,
        closedVisitId: null,
        closeReason: null,
        closeNote: null,
      } satisfies DentalRecord;
      for (const gone of replacedBy(open, row)) close(gone, 'replaced', null);
      added.push(row);
      open.push(row);
    }
    await this.dental.add(manager, added);
    for (const record of old) {
      if (!open.includes(record)) await this.dental.close(manager, record);
    }
  }

  private async chartOf(user: AuthUser, patient: Patient): Promise<Chart> {
    const all = await this.dental.findOf(patient);
    const open = all.filter(({ closedVisitId }) => !closedVisitId);
    const planned = user.permissions.includes('treatmentPlans.view')
      ? await this.steps.plannedFor(patient)
      : null;
    const effects = planned
      ? await this.dental.effectsOf(patient.mainClinicId)
      : [];
    return {
      ...(await this.named(patient, open)),
      conflicts: conflictsOf(open),
      planned:
        planned?.map((one) => ({
          ...one,
          effect:
            effects.find(({ serviceId }) => serviceId === one.step.serviceId)
              ?.effect ?? null,
        })) ?? null,
    };
  }

  private async named(
    { mainClinicId }: Patient,
    records: DentalRecord[],
  ): Promise<RecordsDetails> {
    const ids = records.flatMap(({ visitId, closedVisitId }) =>
      closedVisitId ? [visitId, closedVisitId] : [visitId],
    );
    const visits = await this.visits.findAll(mainClinicId, [...new Set(ids)]);
    return {
      records,
      visits: new Map(visits.map((visit) => [visit.id, visit])),
      staff: await this.access.staffOf(
        mainClinicId,
        visits.map(({ doctorId }) => doctorId),
      ),
    };
  }
}
