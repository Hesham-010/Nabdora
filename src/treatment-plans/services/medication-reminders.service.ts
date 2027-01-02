import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { nextDose } from '../doses.js';
import { TreatmentPlansRepository } from '../treatment-plans.repository.js';
import { PlanNotifierService } from './plan-notifier.service.js';

const BATCH = 500;
/** After the server was down, a reminder older than this would confuse more than it helps. */
const LATE = 30 * 60_000;

/** Reminds the patients who asked for it of their medicines, at the time of each. */
@Injectable()
export class MedicationRemindersService {
  constructor(
    private readonly plans: TreatmentPlansRepository,
    private readonly patients: PatientBookingsService,
    private readonly notifier: PlanNotifierService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async sendDue(now = new Date()): Promise<void> {
    let due;
    do {
      due = await this.plans.claimDue(now, BATCH, (one) => nextDose(one, now));
      const fresh = due.filter(
        ({ nextDoseAt }) => now.getTime() - nextDoseAt!.getTime() < LATE,
      );
      const expiresAt = new Date(now.getTime() + LATE);
      for (const clinic of new Set(fresh.map(({ clinicId }) => clinicId))) {
        const own = fresh.filter(({ clinicId }) => clinicId === clinic);
        const planIds = new Set(own.map(({ planId }) => planId));
        await this.remind(clinic, [...planIds], expiresAt);
      }
    } while (due.length === BATCH);
  }

  /** Several medicines at one time are one message. */
  private async remind(
    mainClinicId: string,
    planIds: string[],
    expiresAt: Date,
  ): Promise<void> {
    const plans = await this.plans.findPlans(mainClinicId, planIds);
    const reminders = await this.plans.remindersOf(plans);
    const patients = await this.patients.findAll(mainClinicId, [
      ...new Set(plans.map(({ patientId }) => patientId)),
    ]);
    for (const patient of patients.values()) {
      if (patient.archivedAt) continue;
      const own = plans.filter(({ patientId }) => patientId === patient.id);
      const only = reminders
        .filter(({ planId }) => own.some(({ id }) => id === planId))
        .map(({ accountId }) => accountId);
      await this.notifier.tell('medicationReminder', patient, {
        only,
        expiresAt,
      });
    }
  }
}
