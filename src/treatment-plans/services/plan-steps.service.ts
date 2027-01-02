import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuthUser } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import {
  type VisitDetails,
  VisitsService,
} from '../../visits/services/visits.service.js';
import type { Patient } from '../../patients/patient.entities.js';
import type { Visit } from '../../visits/visit.entities.js';
import type { PlanStep, TreatmentPlan } from '../treatment-plan.entities.js';
import {
  type PlanParts,
  TreatmentPlansRepository,
} from '../treatment-plans.repository.js';

export interface PlanInvoice {
  id: string;
  number: number;
  total: number;
  discount: number;
  paid: number;
  due: number;
}

/** What the payments module knows of steps. */
export interface StepInvoices {
  /** How many of each step live invoices have. */
  countOf(
    steps: PlanStep[],
    manager?: EntityManager,
  ): Promise<Map<string, number>>;
  listOf(steps: PlanStep[]): Promise<PlanInvoice[]>;
}

/** Where a step is done. */
export type StepPlace = Pick<PlanStep, 'serviceId' | 'teeth' | 'surfaces'>;

/** What the dental module knows of steps. */
export interface StepTeeth {
  /** Throws when the step does not fit the teeth, or has teeth outside dentistry. */
  check(plan: TreatmentPlan, steps: StepPlace[]): Promise<void>;
  /** The steps this visit finished, in place of those it said before. */
  apply(
    manager: EntityManager,
    visit: Visit,
    patient: Patient,
    finished: PlanStep[],
  ): Promise<void>;
}

/** A step with teeth that is not done yet. */
export interface PlannedStep {
  step: PlanStep;
  plan: TreatmentPlan;
}

/** An accepted step, for its invoice. */
export interface StepToBill {
  step: PlanStep;
  plan: TreatmentPlan;
  /** The most that can be invoiced: what the patient accepted, or what was done of one that is closed. */
  limit: number;
  /** In closed visits. */
  done: number;
}

const sum = (rows: { quantity: number }[]) =>
  rows.reduce((total, { quantity }) => total + quantity, 0);

/** Does the steps of a plan in a visit, and tells the invoices about them. */
@Injectable()
export class PlanStepsService {
  private invoices: StepInvoices;
  private teeth: StepTeeth;

  constructor(
    private readonly plans: TreatmentPlansRepository,
    private readonly visits: VisitsService,
    private readonly patients: PatientBookingsService,
  ) {}

  /** The payments module depends on this one, so it gives this when it starts. */
  useInvoices(invoices: StepInvoices): void {
    this.invoices = invoices;
  }

  /** As `useInvoices()`, for the dental module. */
  useTeeth(teeth: StepTeeth): void {
    this.teeth = teeth;
  }

  async checkTeeth(
    plan: TreatmentPlan,
    steps: (Pick<StepPlace, 'serviceId'> & Partial<StepPlace>)[],
  ): Promise<void> {
    await this.teeth.check(
      plan,
      steps.map(({ serviceId, teeth = [], surfaces = [] }) => ({
        serviceId,
        teeth,
        surfaces,
      })),
    );
  }

  /** What is left to do of every plan that is not closed. The caller checks who may see the patient. */
  async plannedFor(patient: Patient): Promise<PlannedStep[]> {
    const plans = await this.plans.findOpen(patient);
    const { steps, work } = await this.plans.partsOf(plans);
    return steps
      .filter(
        ({ id, teeth, quantity, cancelledAt }) =>
          teeth.length > 0 &&
          !cancelledAt &&
          quantity > sum(work.filter(({ stepId }) => stepId === id)),
      )
      .map((step) => ({
        step,
        plan: plans.find(({ id }) => id === step.planId)!,
      }));
  }

  async invoicedOf(
    steps: PlanStep[],
  ): Promise<{ counts: Map<string, number>; invoices: PlanInvoice[] }> {
    return {
      counts: await this.invoices.countOf(steps),
      invoices: await this.invoices.listOf(steps),
    };
  }

  /** The accepted steps that are not all done, or being done in an open visit. */
  openOf({ steps, work }: Pick<PlanParts, 'steps' | 'work'>): PlanStep[] {
    return steps.filter(
      ({ id, quantity, acceptedAt, cancelledAt }) =>
        acceptedAt &&
        !cancelledAt &&
        quantity > sum(work.filter(({ stepId }) => stepId === id)),
    );
  }

  async cancel(
    manager: EntityManager,
    user: AuthUser,
    step: PlanStep,
    { reason, allowInvoiced }: { reason: string; allowInvoiced: boolean },
  ): Promise<void> {
    const done = sum(await this.plans.workOf([step], manager));
    const invoiced = await this.invoices.countOf([step], manager);
    if (!allowInvoiced && (invoiced.get(step.id) ?? 0) > done) {
      throw new AppException(HttpStatus.CONFLICT, 'STEP_INVOICED');
    }
    await this.plans.updateSteps(manager, [step], {
      cancelledAt: new Date(),
      cancelledBy: user.id,
      cancelReason: reason,
    });
  }

  /**
   * Everything this visit did of the patient's plans, in place of what it said
   * before. The finished ones go into the services of the visit by themselves,
   * at the price the patient accepted.
   */
  async record(
    user: AuthUser,
    visitId: string,
    wanted: { stepId: string; quantity: number; note?: string | null }[],
  ): Promise<VisitDetails> {
    return this.visits.writeOpen(
      user,
      visitId,
      async (manager, visit, patient) => {
        const { mainClinicId } = visit;
        const steps = await this.plans.findSteps(
          mainClinicId,
          wanted.map(({ stepId }) => stepId),
          manager,
        );
        const plans = await this.plans.findPlans(
          mainClinicId,
          steps.map(({ planId }) => planId),
          manager,
        );
        const work = await this.plans.workOf(steps, manager);
        const lines = [];
        const finished: PlanStep[] = [];
        for (const { stepId, quantity } of wanted) {
          const step = steps.find(({ id }) => id === stepId);
          const plan = plans.find(({ id }) => id === step?.planId);
          if (
            !step ||
            plan?.patientId !== patient.id ||
            plan.clinicSpecializationId !== visit.clinicSpecializationId
          ) {
            throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
          }
          if (!step.acceptedAt) {
            throw new AppException(HttpStatus.CONFLICT, 'STEP_NOT_ACCEPTED');
          }
          const own = work.filter((one) => one.stepId === stepId);
          const here = own.find((one) => one.visitId === visitId);
          // What this visit already has stays possible after the plan or the step was closed meanwhile.
          const isClosed = plan.closedBy !== null || step.cancelledAt !== null;
          if (isClosed && (!here || quantity > here.quantity)) {
            throw new AppException(HttpStatus.CONFLICT, 'PLAN_CLOSED');
          }
          const before = sum(own) - (here?.quantity ?? 0);
          if (before + quantity > step.quantity) {
            throw new AppException(HttpStatus.CONFLICT, 'STEP_DONE');
          }
          if (quantity > 0) {
            if (before + quantity === step.quantity) finished.push(step);
            const { serviceId, nameAr, nameEn, price } = step;
            lines.push({ serviceId, nameAr, nameEn, price, quantity, stepId });
          }
        }
        await this.plans.replaceWork(
          manager,
          visit,
          wanted.map(({ stepId, quantity, note }) => ({
            stepId,
            quantity,
            note: note ?? null,
          })),
        );
        await this.visits.replaceStepServices(manager, visit, lines);
        await this.teeth.apply(manager, visit, patient, finished);
        await this.patients.log(manager, user, patient, {
          action: 'visitUpdated',
          fields: ['planWork'],
          targetId: visitId,
        });
      },
    );
  }

  /** For the payments module. Its caller checks who may see the patient. */
  async findToBill(
    mainClinicId: string,
    ids: string[],
    manager?: EntityManager,
  ): Promise<Map<string, StepToBill>> {
    const steps = await this.plans.findSteps(mainClinicId, ids, manager);
    const plans = await this.plans.findPlans(
      mainClinicId,
      steps.map(({ planId }) => planId),
      manager,
    );
    const done = await this.plans.doneOf(steps, manager);
    return new Map(
      steps
        .filter(({ acceptedAt }) => acceptedAt)
        .map((step) => {
          const plan = plans.find(({ id }) => id === step.planId)!;
          const own = done.get(step.id) ?? 0;
          const isClosed = step.cancelledAt !== null || plan.closedBy !== null;
          return [
            step.id,
            { step, plan, done: own, limit: isClosed ? own : step.quantity },
          ];
        }),
    );
  }
}
