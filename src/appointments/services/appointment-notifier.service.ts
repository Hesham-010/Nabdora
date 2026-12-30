import { Injectable, Logger } from '@nestjs/common';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { Lang } from '../../i18n/messages.js';
import { localize } from '../../i18n/translate.js';
import type { NotificationType } from '../../notifications/notification-types.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { readableMoment } from '../../time/cairo-time.js';
import { UsersService } from '../../users/services/users.service.js';
import type { Appointment } from '../appointment.entities.js';

type PatientMessage = Extract<NotificationType, `appointment${string}`>;
type StaffMessage = Extract<NotificationType, `online${string}`>;

/**
 * Tells people about an appointment, after the transaction commits. The texts
 * hold the clinic and the time only, never the doctor, the specialization or
 * the service: they show on a locked screen. Never throws.
 */
@Injectable()
export class AppointmentNotifierService {
  private readonly logger = new Logger(AppointmentNotifierService.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly patients: PatientBookingsService,
    private readonly clinics: ClinicsService,
    private readonly users: UsersService,
  ) {}

  /** Every website account that sees the file, and one SMS to the phone in it. */
  async tellPatient(
    type: PatientMessage,
    appointment: Appointment,
  ): Promise<void> {
    await this.quietly(async () => {
      const { mainClinicId, patientId } = appointment;
      const patient = (
        await this.patients.findAll(mainClinicId, [patientId])
      ).get(patientId)!;
      const accounts = await this.patients.accountsOf(patient);
      const messageIn = await this.messageOf(appointment);
      for (const { id, email, lang } of accounts) {
        await this.notifications.send({
          ...messageIn(lang),
          type,
          to: { accountId: id, email, lang },
          only: ['email', 'push'],
        });
      }
      const phone = patient.phone ?? patient.guardianPhone;
      if (phone) {
        const lang = accounts[0]?.lang;
        await this.notifications.send({
          ...messageIn(lang),
          type,
          to: { phone, lang },
          only: ['sms'],
        });
      }
    });
  }

  /** The doctor, and whoever sees every appointment of the place. */
  async tellStaff(type: StaffMessage, appointment: Appointment): Promise<void> {
    await this.quietly(async () => {
      const { mainClinicId, clinicId, doctorId } = appointment;
      const staff = await this.users.staffWith(
        mainClinicId,
        clinicId,
        'appointments.viewAll',
      );
      const messageIn = await this.messageOf(appointment);
      for (const accountId of new Set([doctorId, ...staff.map((u) => u.id)])) {
        await this.notifications.send({
          ...messageIn('ar'),
          type,
          to: { accountId },
        });
      }
    });
  }

  private async messageOf({
    mainClinicId,
    clinicId,
    startsAt,
  }: Appointment): Promise<
    (lang?: Lang) => {
      clinicId: string;
      params: Record<string, string>;
      expiresAt: Date;
    }
  > {
    const family = await this.clinics.familyOf(mainClinicId);
    const places = family.filter(
      ({ id }) => id === mainClinicId || id === clinicId,
    );
    // The main clinic first, then the branch.
    places.sort(
      (a, b) => Number(Boolean(a.parentId)) - Number(Boolean(b.parentId)),
    );
    return (lang = 'ar') => ({
      clinicId,
      params: {
        clinic: places
          .map(({ nameAr, nameEn }) => localize(lang, nameAr, nameEn))
          .join(' - '),
        when: readableMoment(startsAt, lang),
      },
      expiresAt: startsAt,
    });
  }

  /** The booking is saved: a message that fails must not turn it into an error. */
  private async quietly(tell: () => Promise<void>): Promise<void> {
    try {
      await tell();
    } catch (error) {
      this.logger.error(
        'Could not tell about an appointment',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
