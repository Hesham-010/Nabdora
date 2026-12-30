import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AppointmentsRepository } from '../appointments.repository.js';
import { AppointmentNotifierService } from './appointment-notifier.service.js';

const HOUR = 60 * 60 * 1000;
const BATCH = 200;

/** The end of the reminder's hour, from now. */
const inAnHour = () => new Date(Date.now() + HOUR);

/** For a new time: one that is less than an hour away needs no reminder, the confirmation is enough. */
export const remindedAtFor = (startsAt: Date): Date | null =>
  startsAt <= inAnHour() ? new Date() : null;

/** Reminds the patient one hour before the appointment (owner's decision). */
@Injectable()
export class AppointmentRemindersService {
  constructor(
    private readonly appointments: AppointmentsRepository,
    private readonly notifier: AppointmentNotifierService,
  ) {}

  /** After the server was down, the late ones go out too, as long as the appointment has not come. */
  @Cron(CronExpression.EVERY_MINUTE)
  async sendDue(): Promise<void> {
    let due;
    do {
      due = await this.appointments.claimDue(inAnHour(), BATCH);
      for (const appointment of due) {
        await this.notifier.tellPatient('appointmentReminder', appointment);
      }
    } while (due.length === BATCH);
  }
}
