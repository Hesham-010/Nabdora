import { Injectable, Logger } from '@nestjs/common';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { localize, translate } from '../../i18n/translate.js';
import type { NotificationType } from '../../notifications/notification-types.js';
import { NotificationsService } from '../../notifications/services/notifications.service.js';
import type { Patient } from '../../patients/patient.entities.js';
import { PatientBookingsService } from '../../patients/services/patient-bookings.service.js';
import { inPounds } from '../billing.js';

/**
 * Tells the patient about money that moved, after the transaction commits, so
 * they notice a payment that was recorded wrong. Never what it was for. The
 * amount is in the email only: a push shows on a locked screen. Never throws.
 */
@Injectable()
export class PaymentNotifierService {
  private readonly logger = new Logger(PaymentNotifierService.name);

  constructor(
    private readonly notifications: NotificationsService,
    private readonly patients: PatientBookingsService,
    private readonly clinics: ClinicsService,
  ) {}

  async tell(
    type: Extract<NotificationType, `payment${string}`>,
    patient: Patient,
    clinicId: string,
    amount: number,
  ): Promise<void> {
    try {
      const family = await this.clinics.familyOf(patient.mainClinicId);
      const { nameAr, nameEn } = family.find(({ parentId }) => !parentId)!;
      for (const { id, email, lang } of await this.patients.accountsOf(
        patient,
      )) {
        for (const channel of ['email', 'push'] as const) {
          await this.notifications.send({
            type,
            clinicId,
            to: { accountId: id, email, lang },
            only: [channel],
            params: {
              clinic: localize(lang, nameAr, nameEn),
              amount:
                channel === 'email'
                  ? translate(lang, 'payment.amount', {
                      amount: inPounds(amount),
                    })
                  : translate(lang, 'payment.someAmount'),
            },
          });
        }
      }
    } catch (error) {
      this.logger.error(
        'Could not tell about a payment',
        error instanceof Error ? error.stack : undefined,
      );
    }
  }
}
