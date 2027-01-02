import { HttpStatus, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AppointmentsService } from '../../appointments/services/appointments.service.js';
import type { AuthPatient, AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import type {
  ActivityAction,
  Patient,
} from '../../patients/patient.entities.js';
import { MyFilesService } from '../../patients/services/my-files.service.js';
import { PatientAccessService } from '../../patients/services/patient-access.service.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { ServicesService } from '../../services/services/services.service.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import { addDays, today } from '../../time/cairo-time.js';
import type { User } from '../../users/user.entity.js';
import {
  type RecordDetails,
  RecordDetailsService,
} from '../../visits/services/record-details.service.js';
import { nextDose } from '../doses.js';
import type {
  PlanMedication,
  PlanStatus,
  PlanStep,
  TreatmentPlan,
} from '../treatment-plan.entities.js';
import {
  type PlanParts,
  STATUS,
  TreatmentPlansRepository,
} from '../treatment-plans.repository.js';
import { PlanNotifierService } from './plan-notifier.service.js';
import { PlanStepsService } from './plan-steps.service.js';

export const planList: ListConfig = {
  alias: 'plan',
  filters: {
    patientId: { column: 'plan.patientId', op: 'eq' },
    doctorId: { column: 'plan.doctorId', op: 'eq' },
    clinicId: { column: 'plan.clinicId', op: 'eq' },
    clinicSpecializationId: {
      column: 'plan.clinicSpecializationId',
      op: 'eq',
    },
    status: { column: STATUS, op: 'in' },
  },
  search: ['plan.title'],
  sort: { createdAt: 'plan.createdAt' },
  defaultSort: '-createdAt',
};

export const myPlanList: ListConfig = { ...planList, filters: {}, search: [] };

const MAX_LINES = 100;

export type PlanText = Pick<
  TreatmentPlan,
  'title' | 'goal' | 'instructions' | 'internalNotes'
>;

export type NewMedication = Pick<PlanMedication, 'name'> &
  Partial<
    Pick<
      PlanMedication,
      | 'dosage'
      | 'times'
      | 'weekdays'
      | 'asNeeded'
      | 'food'
      | 'route'
      | 'instructions'
      | 'startsOn'
    >
  > & { days?: number | null };

export type StepData = Pick<PlanStep, 'serviceId' | 'quantity'> &
  Partial<
    Pick<
      PlanStep,
      'price' | 'position' | 'phase' | 'gapDays' | 'teeth' | 'surfaces' | 'note'
    >
  >;

export interface PlanDetails extends RecordDetails<TreatmentPlan>, PlanParts {
  status: PlanStatus;
}

export interface WholePlan extends PlanDetails {
  staff: Map<string | null, User>;
  /** Null without `payments.view`. */
  money: Awaited<ReturnType<PlanStepsService['invoicedOf']>> | null;
}

export interface MyPlan extends PlanDetails {
  hasReminders: boolean;
}

/** A plan as a change finds it, with the patient locked. */
interface Open {
  manager: EntityManager;
  plan: TreatmentPlan;
  patient: Patient;
  parts: PlanParts;
}

/**
 * Plans of treatment. Whoever may open the patient's file reads them. Only the
 * doctor of a plan writes in it, and anyone with `treatmentPlans.update`
 * records what the patient decided.
 */
@Injectable()
export class TreatmentPlansService {
  constructor(
    private readonly plans: TreatmentPlansRepository,
    private readonly steps: PlanStepsService,
    private readonly access: PatientAccessService,
    private readonly patients: PatientBookingsService,
    private readonly myFiles: MyFilesService,
    private readonly details: RecordDetailsService,
    private readonly services: ServicesService,
    private readonly specializations: ClinicSpecializationsService,
    private readonly appointments: AppointmentsService,
    private readonly clinics: ClinicsService,
    private readonly notifier: PlanNotifierService,
    private readonly dataSource: DataSource,
  ) {}

  async list(
    user: AuthUser,
    query: ListQueryDto & { patientId?: string },
  ): Promise<[PlanDetails[], number]> {
    if (query.patientId) {
      await this.access.open(user, query.patientId, { action: 'plansListed' });
    }
    const [rows, total] = await this.plans.listVisible(
      await this.access.scopeOf(user),
      query,
      planList,
    );
    return [await this.detailsOf(rows), total];
  }

  /**
   * Running plans with a step left whose patient has no coming appointment in
   * the specialization: someone should call them.
   */
  // shortcut: reads every running plan the user sees, move it to SQL when a clinic has tens of thousands.
  async listStalled(
    user: AuthUser,
    { page, limit }: ListQueryDto,
  ): Promise<[PlanDetails[], number]> {
    const scope = await this.access.scopeOf(user);
    const running = await this.plans.findRunning(scope);
    const coming = await this.appointments.comingOf(
      scope.mainClinicId,
      running.map(({ patientId }) => patientId),
    );
    const stalled = running.filter(
      (plan) =>
        !coming.some(
          (one) =>
            one.patientId === plan.patientId &&
            one.clinicSpecializationId === plan.clinicSpecializationId,
        ),
    );
    const rows = stalled.slice((page - 1) * limit, page * limit);
    return [await this.detailsOf(rows), stalled.length];
  }

  async get(user: AuthUser, id: string): Promise<WholePlan> {
    const plan = await this.find(user, id);
    await this.access.open(user, plan.patientId, {
      action: 'planOpened',
      targetId: id,
    });
    return this.whole(user, plan);
  }

  /** Without opening the file again: for the answer of a change. */
  async read(user: AuthUser, id: string): Promise<WholePlan> {
    return this.whole(user, await this.find(user, id));
  }

  async create(
    user: AuthUser,
    data: Pick<PlanText, 'title'> &
      Partial<PlanText> & { patientId: string; clinicSpecializationId: string },
  ): Promise<string> {
    const { patientId, clinicSpecializationId, ...text } = data;
    await this.specializations.find(user, clinicSpecializationId);
    await this.assertDoctor(
      user.roleClinicIds[0],
      clinicSpecializationId,
      user.id,
    );
    return this.access.change(user, patientId, async (manager, patient) => {
      const { id } = await this.plans.insertWith(manager, {
        ...text,
        clinicSpecializationId,
        patientId,
        clinicId: patient.clinicId,
        mainClinicId: patient.mainClinicId,
        doctorId: user.id,
      });
      return [id, { action: 'planCreated', targetId: id }];
    });
  }

  async updateText(
    user: AuthUser,
    id: string,
    text: Partial<PlanText>,
  ): Promise<void> {
    await this.write(user, id, Object.keys(text), ({ manager, plan }) =>
      this.plans.updateWith(manager, plan, text),
    );
  }

  /** At once for a whole prescription, so the patient gets one message. */
  async addMedications(
    user: AuthUser,
    id: string,
    medications: NewMedication[],
  ): Promise<void> {
    await this.write(
      user,
      id,
      ['medications'],
      async ({ manager, plan, parts }) => {
        assertRoom(parts.medications.length + medications.length);
        const now = new Date();
        const reminders = await this.plans.remindersOf([plan], manager);
        const rows = medications.map(({ days, ...one }) => {
          const startsOn = one.startsOn ?? today();
          const row = {
            ...one,
            times: one.times ?? [],
            weekdays: one.weekdays ?? null,
            asNeeded: one.asNeeded ?? false,
            startsOn,
            endsOn: days ? addDays(startsOn, days - 1) : null,
            stoppedAt: null,
          };
          if (row.asNeeded && row.times.length > 0) {
            throw new AppException(
              HttpStatus.BAD_REQUEST,
              'AS_NEEDED_HAS_TIMES',
            );
          }
          return {
            ...row,
            nextDoseAt: reminders.length > 0 ? nextDose(row, now) : null,
            planId: id,
            clinicId: plan.mainClinicId,
            createdBy: user.id,
          };
        });
        await this.plans.addMedications(manager, rows);
        await this.plans.updateWith(manager, plan);
      },
      { tell: true },
    );
  }

  /** To change a dose, the old one is stopped and a new one is added: both stay in the history. */
  async stopMedication(
    user: AuthUser,
    id: string,
    medicationId: string,
    stopReason: string,
  ): Promise<void> {
    await this.write(
      user,
      id,
      ['medications'],
      async ({ manager, plan, parts }) => {
        const medication = pick(parts.medications, medicationId);
        if (medication.stoppedAt) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_CHANGED');
        }
        await this.plans.updateMedication(manager, medication, {
          stoppedAt: new Date(),
          stoppedBy: user.id,
          stopReason,
          nextDoseAt: null,
        });
        await this.plans.updateWith(manager, plan);
      },
      { tell: true },
    );
  }

  /** In a draft only: what the patient was told to take stays in the history. */
  async removeMedication(
    user: AuthUser,
    id: string,
    medicationId: string,
  ): Promise<void> {
    await this.write(
      user,
      id,
      ['medications'],
      async ({ manager, plan, parts }) => {
        const medication = pick(parts.medications, medicationId);
        if (plan.presentedAt) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_PRESENTED');
        }
        await this.plans.deleteMedication(manager, medication);
        await this.plans.updateWith(manager, plan);
      },
    );
  }

  async addSteps(user: AuthUser, id: string, steps: StepData[]): Promise<void> {
    await this.steps.checkTeeth(await this.find(user, id), steps);
    await this.write(
      user,
      id,
      ['steps'],
      async ({ manager, plan, parts }) => {
        assertRoom(parts.steps.length + steps.length);
        const last = Math.max(-1, ...parts.steps.map((one) => one.position));
        const rows = [];
        for (const [index, step] of steps.entries()) {
          rows.push({
            ...step,
            position: step.position ?? last + 1 + index,
            ...(await this.offerOf(manager, plan, step)),
            planId: id,
            clinicId: plan.mainClinicId,
          });
        }
        await this.plans.addSteps(manager, rows);
        await this.plans.updateWith(manager, plan);
      },
      { tell: true },
    );
  }

  /** Until the patient accepts it. */
  async updateStep(
    user: AuthUser,
    id: string,
    stepId: string,
    changes: Partial<StepData>,
  ): Promise<void> {
    const { serviceId, teeth, surfaces } = changes;
    if (serviceId ?? teeth ?? surfaces) {
      const found = await this.find(user, id);
      const old = pick((await this.plans.partsOf([found])).steps, stepId);
      await this.steps.checkTeeth(found, [
        {
          serviceId: serviceId ?? old.serviceId,
          teeth: teeth ?? old.teeth,
          surfaces: surfaces ?? old.surfaces,
        },
      ]);
    }
    await this.write(user, id, ['steps'], async ({ manager, plan, parts }) => {
      const step = offered(parts.steps, stepId);
      const isPriced =
        changes.serviceId !== undefined || changes.price !== undefined;
      await this.plans.updateSteps(manager, [step], {
        ...changes,
        ...(isPriced &&
          (await this.offerOf(manager, plan, {
            serviceId: changes.serviceId ?? step.serviceId,
            price: changes.price,
          }))),
      });
      await this.plans.updateWith(manager, plan);
    });
  }

  async removeStep(user: AuthUser, id: string, stepId: string): Promise<void> {
    await this.write(user, id, ['steps'], async ({ manager, plan, parts }) => {
      await this.plans.deleteStep(manager, offered(parts.steps, stepId));
      await this.plans.updateWith(manager, plan);
    });
  }

  /** From now on the patient sees it, and takes the medicines. Steps wait for the patient to accept. */
  async present(user: AuthUser, id: string): Promise<void> {
    await this.write(
      user,
      id,
      ['presentedAt'],
      async ({ manager, plan, parts }) => {
        if (plan.presentedAt) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_PRESENTED');
        }
        if (
          !plan.instructions &&
          parts.medications.length + parts.steps.length === 0
        ) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_EMPTY');
        }
        await this.plans.updateWith(manager, plan, { presentedAt: new Date() });
      },
      { tell: true },
    );
  }

  /** The doctor ends it, such as one with a medicine that goes on without an end. */
  async finish(user: AuthUser, id: string): Promise<void> {
    await this.write(
      user,
      id,
      ['finishedAt'],
      async ({ manager, plan, parts }) => {
        if (!plan.presentedAt) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_CLOSED');
        }
        const open = this.steps.openOf(parts);
        if (open.length > 0) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_HAS_STEPS');
        }
        await this.plans.updateWith(manager, plan, {
          finishedAt: new Date(),
          closedBy: user.id,
        });
      },
    );
  }

  /** What the patient said in the clinic. `version` is of the plan they saw, and without `stepIds` they accept everything offered. */
  async accept(
    user: AuthUser,
    id: string,
    { version, stepIds }: { version: number; stepIds?: string[] },
  ): Promise<void> {
    await this.record(
      user,
      id,
      'planAccepted',
      async ({ manager, plan, parts }) => {
        assertOpen(plan);
        if (!plan.presentedAt) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_NOT_PRESENTED');
        }
        if (plan.version !== version) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_CHANGED');
        }
        const steps = stepIds
          ? stepIds.map((stepId) => offered(parts.steps, stepId))
          : parts.steps.filter(({ acceptedAt }) => !acceptedAt);
        if (steps.length === 0) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_CHANGED');
        }
        await this.plans.updateSteps(manager, steps, {
          acceptedAt: new Date(),
          acceptedBy: user.id,
        });
        await this.plans.updateWith(manager, plan);
      },
    );
  }

  async reject(
    user: AuthUser,
    id: string,
    closeReason: string | null,
  ): Promise<void> {
    await this.record(
      user,
      id,
      'planRejected',
      async ({ manager, plan, parts }) => {
        assertOpen(plan);
        if (!plan.presentedAt) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_NOT_PRESENTED');
        }
        if (parts.steps.some(({ acceptedAt }) => acceptedAt)) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_ACCEPTED');
        }
        await this.plans.updateWith(manager, plan, {
          rejectedAt: new Date(),
          closedBy: user.id,
          closeReason,
        });
      },
    );
  }

  /** In the middle, such as a patient who travels. What was done stays. */
  async stop(user: AuthUser, id: string, closeReason: string): Promise<void> {
    await this.record(user, id, 'planStopped', async ({ manager, plan }) => {
      assertOpen(plan);
      await this.plans.updateWith(manager, plan, {
        stoppedAt: new Date(),
        closedBy: user.id,
        closeReason,
      });
    });
  }

  /** Opens one that was stopped, rejected or finished by the doctor. */
  async resume(user: AuthUser, id: string): Promise<void> {
    await this.record(
      user,
      id,
      'planResumed',
      async ({ manager, plan, parts }) => {
        if (!plan.closedBy) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_CHANGED');
        }
        await this.plans.updateWith(manager, plan, {
          rejectedAt: null,
          stoppedAt: null,
          finishedAt: null,
          closedBy: null,
          closeReason: null,
        });
        // The doses it missed are over.
        if ((await this.plans.remindersOf([plan], manager)).length > 0) {
          await this.scheduleDoses(manager, parts.medications);
        }
      },
    );
  }

  /** For a doctor who left. The new one follows the patient from now on. */
  async changeDoctor(
    user: AuthUser,
    id: string,
    doctorId: string,
  ): Promise<void> {
    // It opens the file to another doctor.
    if (!user.permissions.includes('patients.assignDoctors')) {
      throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    }
    const { mainClinicId, clinicSpecializationId } = await this.find(user, id);
    await this.assertDoctor(mainClinicId, clinicSpecializationId, doctorId);
    await this.record(
      user,
      id,
      'planDoctorChanged',
      async ({ manager, plan, patient }) => {
        await this.plans.updateWith(manager, plan, { doctorId });
        await this.patients.keepFollowing(manager, patient, doctorId);
      },
    );
  }

  /** What was not done of an accepted step. */
  async cancelStep(
    user: AuthUser,
    id: string,
    stepId: string,
    data: { reason: string; allowInvoiced: boolean },
  ): Promise<void> {
    await this.write(
      user,
      id,
      ['steps'],
      async ({ manager, plan, parts }) => {
        const step = pick(parts.steps, stepId);
        if (!this.steps.openOf(parts).includes(step)) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_CHANGED');
        }
        await this.steps.cancel(manager, user, step, data);
        await this.plans.updateWith(manager, plan);
      },
      { tell: true },
    );
  }

  // On the website.

  async listMine(
    account: AuthPatient,
    patientId: string,
    query: ListQueryDto,
  ): Promise<[MyPlan[], number]> {
    const patient = await this.myFiles.open(account, patientId, {
      action: 'plansListed',
    });
    const [rows, total] = await this.plans.listOf(
      patient,
      await this.clinics.familyIds(patient.mainClinicId),
      query,
      myPlanList,
    );
    const reminders = await this.plans.remindersOf(rows);
    return [
      (await this.detailsOf(rows)).map((details) => ({
        ...details,
        hasReminders: reminders.some(
          ({ planId, accountId }) =>
            planId === details.row.id && accountId === account.id,
        ),
      })),
      total,
    ];
  }

  /** Each account turns them on for itself. */
  async setReminders(
    account: AuthPatient,
    patientId: string,
    id: string,
    isOn: boolean,
  ): Promise<void> {
    const { mainClinicId } = await this.myFiles.open(account, patientId, {
      action: 'planRemindersChanged',
      targetId: id,
    });
    await this.dataSource.transaction(async (manager) => {
      await this.patients.lock(manager, mainClinicId, patientId);
      const plan = await this.plans.findIn(mainClinicId, id, manager);
      if (plan?.patientId !== patientId || !plan.presentedAt) {
        throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
      }
      await this.plans.setReminder(manager, plan, account.id, isOn);
      if (isOn) {
        const { medications } = await this.plans.partsOf([plan], manager);
        await this.scheduleDoses(manager, medications);
      }
    });
  }

  private async scheduleDoses(
    manager: EntityManager,
    medications: PlanMedication[],
  ): Promise<void> {
    const now = new Date();
    for (const medication of medications) {
      await this.plans.updateMedication(manager, medication, {
        nextDoseAt: nextDose(medication, now),
      });
    }
  }

  /** The names and the price of a step. Only a fixed price is known before the doctor writes one. */
  private async offerOf(
    manager: EntityManager,
    { mainClinicId, clinicSpecializationId }: TreatmentPlan,
    { serviceId, price }: Pick<StepData, 'serviceId' | 'price'>,
  ): Promise<Pick<PlanStep, 'nameAr' | 'nameEn' | 'price'>> {
    await this.services.assertAvailable(
      mainClinicId,
      clinicSpecializationId,
      serviceId,
      { manager },
    );
    const [service] = await this.services.findAll(
      mainClinicId,
      [serviceId],
      manager,
    );
    const { nameAr, nameEn } = service;
    if (service.priceType !== 'fixed') {
      return { nameAr, nameEn, price: price ?? null };
    }
    if ((price ?? service.price) !== service.price) {
      throw new AppException(HttpStatus.CONFLICT, 'PRICE_IS_FIXED');
    }
    return { nameAr, nameEn, price: service.price };
  }

  private async assertDoctor(
    mainClinicId: string,
    clinicSpecializationId: string,
    userId: string,
  ): Promise<void> {
    const doctors = await this.specializations.doctorsOf(
      mainClinicId,
      clinicSpecializationId,
    );
    if (!doctors.some(({ id }) => id === userId)) {
      throw new AppException(HttpStatus.CONFLICT, 'NOT_A_DOCTOR');
    }
  }

  /** What its doctor writes. With `tell`, the patient hears of it, once they see the plan. */
  private async write(
    user: AuthUser,
    id: string,
    fields: string[],
    change: (on: Open) => Promise<void>,
    { tell = false } = {},
  ): Promise<void> {
    await this.record(
      user,
      id,
      'planUpdated',
      async (on) => {
        if (on.plan.doctorId !== user.id) {
          throw new AppException(HttpStatus.FORBIDDEN, 'NOT_YOUR_PLAN');
        }
        assertOpen(on.plan);
        await change(on);
      },
      fields,
    );
    if (!tell) return;
    const plan = await this.plans.findIn(user.roleClinicIds[0], id);
    if (!plan?.presentedAt) return;
    const patients = await this.patients.findAll(plan.mainClinicId, [
      plan.patientId,
    ]);
    await this.notifier.tell('planUpdated', patients.get(plan.patientId)!);
  }

  /** With the patient locked, as every change of a visit and an invoice: two of them wait for each other. */
  private async record(
    user: AuthUser,
    id: string,
    action: ActivityAction,
    change: (on: Open) => Promise<void>,
    fields?: string[],
  ): Promise<void> {
    const before = await this.find(user, id);
    await this.access.change(
      user,
      before.patientId,
      async (manager, patient) => {
        const plan = await this.plans.findIn(before.mainClinicId, id, manager);
        // Moved to another file by a merge, since it was read.
        if (plan?.patientId !== patient.id) {
          throw new AppException(HttpStatus.CONFLICT, 'PLAN_CHANGED');
        }
        const parts = await this.plans.partsOf([plan], manager);
        await change({ manager, plan, patient, parts });
        return [null, { action, targetId: id, fields }];
      },
    );
  }

  /** A plan of a patient the user may not see answers as if it does not exist. */
  private async find(user: AuthUser, id: string): Promise<TreatmentPlan> {
    const plan = await this.plans.findIn(user.roleClinicIds[0], id);
    if (!plan) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    await this.access.open(user, plan.patientId);
    return plan;
  }

  private async whole(user: AuthUser, plan: TreatmentPlan): Promise<WholePlan> {
    const [details] = await this.detailsOf([plan]);
    return {
      ...details,
      money: user.permissions.includes('payments.view')
        ? await this.steps.invoicedOf(details.steps)
        : null,
      staff: await this.access.staffOf(plan.mainClinicId, [
        plan.closedBy,
        ...details.medications.flatMap((one) => [one.createdBy, one.stoppedBy]),
        ...details.steps.flatMap((one) => [one.acceptedBy, one.cancelledBy]),
      ]),
    };
  }

  private async detailsOf(rows: TreatmentPlan[]): Promise<PlanDetails[]> {
    const statuses = await this.plans.statusesOf(rows);
    const { medications, steps, work } = await this.plans.partsOf(rows);
    return (await this.details.of(rows)).map((details) => {
      const own = steps.filter(({ planId }) => planId === details.row.id);
      return {
        ...details,
        status: statuses.get(details.row.id)!,
        medications: medications.filter(
          ({ planId }) => planId === details.row.id,
        ),
        steps: own,
        work: work.filter(({ stepId }) => own.some(({ id }) => id === stepId)),
      };
    });
  }
}

function pick<T extends { id: string }>(rows: T[], id: string): T {
  const row = rows.find((one) => one.id === id);
  if (!row) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
  return row;
}

/** A step the patient has not accepted yet. */
function offered(steps: PlanStep[], id: string): PlanStep {
  const step = pick(steps, id);
  if (step.acceptedAt) {
    throw new AppException(HttpStatus.CONFLICT, 'STEP_ACCEPTED');
  }
  return step;
}

function assertOpen({ closedBy }: TreatmentPlan): void {
  if (closedBy) throw new AppException(HttpStatus.CONFLICT, 'PLAN_CLOSED');
}

function assertRoom(count: number): void {
  if (count > MAX_LINES) {
    throw new AppException(HttpStatus.CONFLICT, 'PLAN_TOO_LONG');
  }
}
