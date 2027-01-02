import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import { PaymentSettingsRepository } from '../payment-settings.repository.js';
import { defaultPaymentRules, type PaymentRules } from '../payment.entities.js';

/** How each clinic takes money, and what it prints on an invoice. */
@Injectable()
export class PaymentSettingsService {
  constructor(
    private readonly settings: PaymentSettingsRepository,
    private readonly clinics: ClinicsService,
  ) {}

  async rulesOf(mainClinicId: string): Promise<PaymentRules> {
    return (await this.settings.findOf(mainClinicId)) ?? defaultPaymentRules;
  }

  async get(user: AuthUser, clinicId: string): Promise<PaymentRules> {
    const { id } = await this.clinics.find(user, 'main', clinicId);
    return this.rulesOf(id);
  }

  async update(
    user: AuthUser,
    clinicId: string,
    changes: Partial<PaymentRules>,
  ): Promise<PaymentRules> {
    const old = await this.get(user, clinicId);
    await this.settings.save(clinicId, {
      methods: changes.methods ?? old.methods,
      // Null clears them.
      taxNumber:
        changes.taxNumber === undefined ? old.taxNumber : changes.taxNumber,
      invoiceNote:
        changes.invoiceNote === undefined
          ? old.invoiceNote
          : changes.invoiceNote,
    });
    return this.rulesOf(clinicId);
  }
}
