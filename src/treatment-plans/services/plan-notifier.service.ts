import { Injectable, Logger } from '@nestjs/common';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { localize } from '../../i18n/translate.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import type { Patient } from '../../patients/patient.entities.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';

/**
 * Tells the patient about a plan, after the transaction commits. The texts hold
 * the clinic only, never a medicine or a service: they show on a locked screen.
 * Never throws.
 */
@Injectable()
export class PlanNotifierService {
  private readonly logger = new Logger(PlanNotifierService.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly patients: PatientBookingsService,
    private readonly clinics: ClinicsService,
  ) {}

  /** To every website account of the patient, or only to these. */
  async tell(
    type: 'planUpdated' | 'medicationReminder',
    patient: Patient,
    { only, expiresAt }: { only?: string[]; expiresAt?: Date } = {},
  ): Promise<void> {
    try {
      const family = await this.clinics.familyOf(patient.mainClinicId);
      const { nameAr, nameEn } = family.find(({ parentId }) => !parentId)!;
      const accounts = await this.patients.accountsOf(patient);
      for (const { id, email, lang } of accounts) {
        if (only && !only.includes(id)) continue;
        await this.notifications.send({
          type,
          clinicId: patient.clinicId,
          to: { accountId: id, email, lang },
          params: { clinic: localize(lang, nameAr, nameEn) },
          expiresAt,
        });
      }
    } catch (error) {
      this.logger.error(
        'Could not tell about a treatment plan',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
