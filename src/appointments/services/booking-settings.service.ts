import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import {
  type BookingRules,
  defaultBookingRules,
} from '../appointment.entities.js';
import { BookingSettingsRepository } from '../booking-settings.repository.js';

/** How each clinic takes bookings on the website. */
@Injectable()
export class BookingSettingsService {
  constructor(
    private readonly settings: BookingSettingsRepository,
    private readonly clinics: ClinicsService,
  ) {}

  async rulesOf(mainClinicId: string): Promise<BookingRules> {
    return (await this.settings.findOf(mainClinicId)) ?? defaultBookingRules;
  }

  async get(user: AuthUser, clinicId: string): Promise<BookingRules> {
    const { id } = await this.clinics.find(user, 'main', clinicId);
    return this.rulesOf(id);
  }

  async update(
    user: AuthUser,
    clinicId: string,
    changes: Partial<BookingRules>,
  ): Promise<BookingRules> {
    const old = await this.get(user, clinicId);
    await this.settings.save(clinicId, {
      isOnline: changes.isOnline ?? old.isOnline,
      minNoticeHours: changes.minNoticeHours ?? old.minNoticeHours,
      maxDaysAhead: changes.maxDaysAhead ?? old.maxDaysAhead,
      changeUntilHours: changes.changeUntilHours ?? old.changeUntilHours,
    });
    return this.rulesOf(clinicId);
  }
}
