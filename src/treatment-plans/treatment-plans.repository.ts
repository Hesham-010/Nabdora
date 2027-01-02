import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type EntityManager,
  In,
  IsNull,
  type QueryDeepPartialEntity,
  Repository,
} from 'typeorm';
import { BaseRepository } from '../database/base.repository.js';
import type { ListQueryDto } from '../database/list-query.dto.js';
import { buildListQuery, type ListConfig } from '../database/list-query.js';
import { onConstraint } from '../errors/on-constraint.js';
import {
  type PatientScope,
  patientVisible,
} from '../patients/patient-scope.js';
import type { Patient } from '../patients/patient.entities.js';
import {
  PlanMedication,
  PlanReminder,
  type PlanStatus,
  PlanStep,
  PlanWork,
  TreatmentPlan,
} from './treatment-plan.entities.js';

/** What a plan holds besides its text. */
export interface PlanParts {
  medications: PlanMedication[];
  steps: PlanStep[];
  work: PlanWork[];
}

export const STATUS = 'treatment_plan_status(plan)';

/** Two reminder jobs at once would send one patient two messages for one time. */
const REMINDERS_LOCK = 7_130_001;

const onTooMuch = onConstraint({ treatment_plan_work_fits_step: 'STEP_DONE' });

const STEP_ORDER = { phase: 'ASC', position: 'ASC', createdAt: 'ASC' } as const;

@Injectable()
export class TreatmentPlansRepository extends BaseRepository<TreatmentPlan> {
  constructor(
    @InjectRepository(TreatmentPlan) repository: Repository<TreatmentPlan>,
  ) {
    super(repository);
  }

  /** The plans of every patient the user sees. */
  listVisible(
    { family, places, userId }: PatientScope,
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[TreatmentPlan[], number]> {
    return buildListQuery(
      this.repository,
      family.map(({ id }) => id),
      query,
      config,
    )
      .andWhere(patientVisible('plan.patientId'), { places, userId })
      .getManyAndCount();
  }

  /** For the website: what the clinic showed the patient. The caller has checked whose file it is. */
  listOf(
    { id }: Patient,
    familyIds: string[],
    query: ListQueryDto,
    config: ListConfig,
  ): Promise<[TreatmentPlan[], number]> {
    return buildListQuery(this.repository, familyIds, query, config)
      .andWhere('plan.patientId = :of', { of: id })
      .andWhere('plan.presentedAt IS NOT NULL')
      .getManyAndCount();
  }

  /** The running plans with a step left, the oldest first. */
  findRunning({
    mainClinicId,
    places,
    userId,
  }: PatientScope): Promise<TreatmentPlan[]> {
    return this.repository
      .createQueryBuilder('plan')
      .where('plan.mainClinicId = :mainClinicId', { mainClinicId })
      .andWhere(patientVisible('plan.patientId'), { places, userId })
      .andWhere('plan.presentedAt IS NOT NULL')
      .andWhere(`${STATUS} = 'active'`)
      .andWhere(
        `EXISTS (
          SELECT 1 FROM treatment_plan_steps step
          WHERE step.plan_id = plan.id AND step.accepted_at IS NOT NULL AND step.cancelled_at IS NULL
            AND step.quantity > (SELECT coalesce(sum(work.quantity), 0) FROM treatment_plan_work work WHERE work.step_id = step.id)
        )`,
      )
      .orderBy('plan.createdAt')
      .addOrderBy('plan.id')
      .getMany();
  }

  /** The caller checks who may see it. */
  findIn(
    mainClinicId: string,
    id: string,
    manager: EntityManager = this.repository.manager,
  ): Promise<TreatmentPlan | null> {
    return manager.findOneBy(TreatmentPlan, { id, mainClinicId });
  }

  async statusesOf(
    plans: Pick<TreatmentPlan, 'id' | 'mainClinicId'>[],
    manager: EntityManager = this.repository.manager,
  ): Promise<Map<string, PlanStatus>> {
    const rows = await manager
      .createQueryBuilder(TreatmentPlan, 'plan')
      .select('plan.id', 'id')
      .addSelect(STATUS, 'status')
      .where('plan.id = ANY(:ids)', { ids: plans.map(({ id }) => id) })
      .andWhere('plan.mainClinicId = ANY(:mains)', {
        mains: plans.map(({ mainClinicId }) => mainClinicId),
      })
      .getRawMany<{ id: string; status: PlanStatus }>();
    return new Map(rows.map(({ id, status }) => [id, status]));
  }

  async insertWith(
    manager: EntityManager,
    data: Partial<TreatmentPlan>,
  ): Promise<TreatmentPlan> {
    const plan = manager.create(TreatmentPlan, { ...data, version: 1 });
    await manager.insert(TreatmentPlan, plan);
    return plan;
  }

  /** Also when only its steps or medicines changed: the version goes up. */
  async updateWith(
    manager: EntityManager,
    { id, mainClinicId }: TreatmentPlan,
    changes: QueryDeepPartialEntity<TreatmentPlan> = {},
  ): Promise<void> {
    await manager.update(
      TreatmentPlan,
      { id, mainClinicId },
      { ...changes, version: () => 'version + 1', updatedAt: new Date() },
    );
  }

  async partsOf(
    plans: Pick<TreatmentPlan, 'id' | 'mainClinicId'>[],
    manager: EntityManager = this.repository.manager,
  ): Promise<PlanParts> {
    const where = {
      planId: In(plans.map(({ id }) => id)),
      clinicId: In(plans.map(({ mainClinicId }) => mainClinicId)),
    };
    const medications = await manager.find(PlanMedication, {
      where,
      order: { createdAt: 'ASC', name: 'ASC' },
    });
    const steps = await manager.find(PlanStep, { where, order: STEP_ORDER });
    return { medications, steps, work: await this.workOf(steps, manager) };
  }

  findSteps(
    mainClinicId: string,
    ids: string[],
    manager: EntityManager = this.repository.manager,
  ): Promise<PlanStep[]> {
    return manager.findBy(PlanStep, { id: In(ids), clinicId: mainClinicId });
  }

  findPlans(
    mainClinicId: string,
    ids: string[],
    manager: EntityManager = this.repository.manager,
  ): Promise<TreatmentPlan[]> {
    return manager.findBy(TreatmentPlan, { id: In(ids), mainClinicId });
  }

  /** Of one patient, those that nobody closed. */
  findOpen({
    id,
    mainClinicId,
  }: Pick<Patient, 'id' | 'mainClinicId'>): Promise<TreatmentPlan[]> {
    return this.repository.findBy({
      patientId: id,
      mainClinicId,
      closedBy: IsNull(),
    });
  }

  /** Every visit's, the open one's too. */
  workOf(
    steps: Pick<PlanStep, 'id' | 'clinicId'>[],
    manager: EntityManager = this.repository.manager,
  ): Promise<PlanWork[]> {
    return manager.find(PlanWork, {
      where: {
        stepId: In(steps.map(({ id }) => id)),
        clinicId: In(steps.map(({ clinicId }) => clinicId)),
      },
      order: { createdAt: 'ASC' },
    });
  }

  /** In closed visits, by step: what the clinic may ask money for. */
  async doneOf(
    steps: Pick<PlanStep, 'id' | 'clinicId'>[],
    manager: EntityManager = this.repository.manager,
  ): Promise<Map<string, number>> {
    const rows = await manager
      .createQueryBuilder(PlanWork, 'work')
      .innerJoin(
        'visits',
        'visit',
        `visit.id = work.visitId AND visit.status = 'done'`,
      )
      .select('work.stepId', 'id')
      .addSelect('sum(work.quantity)::int', 'count')
      .where('work.stepId = ANY(:ids)', { ids: steps.map(({ id }) => id) })
      .andWhere('work.clinicId = ANY(:mains)', {
        mains: steps.map(({ clinicId }) => clinicId),
      })
      .groupBy('work.stepId')
      .getRawMany<{ id: string; count: number }>();
    return new Map(rows.map(({ id, count }) => [id, count]));
  }

  async addMedications(
    manager: EntityManager,
    rows: Partial<PlanMedication>[],
  ): Promise<void> {
    await manager.insert(PlanMedication, rows);
  }

  async updateMedication(
    manager: EntityManager,
    { id, clinicId }: PlanMedication,
    changes: QueryDeepPartialEntity<PlanMedication>,
  ): Promise<void> {
    await manager.update(PlanMedication, { id, clinicId }, changes);
  }

  async deleteMedication(
    manager: EntityManager,
    { id, clinicId }: PlanMedication,
  ): Promise<void> {
    await manager.delete(PlanMedication, { id, clinicId });
  }

  async addSteps(
    manager: EntityManager,
    rows: Partial<PlanStep>[],
  ): Promise<void> {
    await manager.insert(PlanStep, rows);
  }

  async updateSteps(
    manager: EntityManager,
    steps: PlanStep[],
    changes: QueryDeepPartialEntity<PlanStep>,
  ): Promise<void> {
    // TypeORM throws on an UPDATE that sets nothing, such as an empty PATCH body.
    if (Object.values(changes).every((value) => value === undefined)) return;
    await manager.update(
      PlanStep,
      {
        id: In(steps.map(({ id }) => id)),
        clinicId: In(steps.map(({ clinicId }) => clinicId)),
      },
      changes,
    );
  }

  async deleteStep(
    manager: EntityManager,
    { id, clinicId }: PlanStep,
  ): Promise<void> {
    await manager.delete(PlanStep, { id, clinicId });
  }

  /** The new rows take the place of the visit's old ones. */
  async replaceWork(
    manager: EntityManager,
    visit: { id: string; mainClinicId: string },
    rows: Pick<PlanWork, 'stepId' | 'quantity' | 'note'>[],
  ): Promise<void> {
    const of = { visitId: visit.id, clinicId: visit.mainClinicId };
    await manager.delete(PlanWork, of);
    if (rows.length > 0) {
      await manager
        .insert(
          PlanWork,
          rows.map((row) => ({ ...row, ...of })),
        )
        .catch(onTooMuch);
    }
  }

  async setReminder(
    manager: EntityManager,
    { id: planId, mainClinicId: clinicId }: TreatmentPlan,
    accountId: string,
    isOn: boolean,
  ): Promise<void> {
    const row = { planId, clinicId, accountId };
    if (isOn) {
      await manager.upsert(PlanReminder, row, ['planId', 'accountId']);
    } else {
      await manager.delete(PlanReminder, row);
    }
  }

  remindersOf(
    plans: Pick<TreatmentPlan, 'id' | 'mainClinicId'>[],
    manager: EntityManager = this.repository.manager,
  ): Promise<PlanReminder[]> {
    return manager.findBy(PlanReminder, {
      planId: In(plans.map(({ id }) => id)),
      clinicId: In(plans.map(({ mainClinicId }) => mainClinicId)),
    });
  }

  /**
   * The medicines whose time came, in every clinic, each moved to its next dose
   * in the same transaction: two servers never take the same one.
   */
  claimDue(
    now: Date,
    limit: number,
    nextDose: (medication: PlanMedication) => Date | null,
  ): Promise<PlanMedication[]> {
    return this.repository.manager.transaction(async (manager) => {
      const [{ free }] = await manager.query<{ free: boolean }[]>(
        'SELECT pg_try_advisory_xact_lock($1) AS free',
        [REMINDERS_LOCK],
      );
      if (!free) return [];
      const due = await manager
        .createQueryBuilder(PlanMedication, 'medication')
        .where('medication.nextDoseAt <= :now', { now })
        .andWhere('medication.stoppedAt IS NULL')
        .andWhere(
          `EXISTS (
            SELECT 1 FROM treatment_plans plan
              JOIN treatment_plan_reminders reminder ON reminder.plan_id = plan.id
            WHERE plan.id = medication.planId AND plan.presented_at IS NOT NULL
              AND num_nonnulls(plan.rejected_at, plan.stopped_at, plan.finished_at) = 0)`,
        )
        .orderBy('medication.nextDoseAt')
        .addOrderBy('medication.planId')
        .limit(limit)
        .setLock('for_no_key_update')
        .setOnLocked('skip_locked')
        .getMany();
      for (const medication of due) {
        await this.updateMedication(manager, medication, {
          nextDoseAt: nextDose(medication),
        });
      }
      return due;
    });
  }

  /** For a merge of two files. */
  async moveAll(
    manager: EntityManager,
    from: Patient,
    to: Patient,
  ): Promise<void> {
    await manager.update(
      TreatmentPlan,
      { patientId: from.id, mainClinicId: from.mainClinicId },
      { patientId: to.id },
    );
  }
}
