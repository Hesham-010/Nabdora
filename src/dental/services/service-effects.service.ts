import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import { AppException } from '../../errors/app.exception.js';
import { ServicesService } from '../../services/services/services.service.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import type { StepPlace } from '../../treatment-plans/services/plan-steps.service.js';
import type { TreatmentPlan } from '../../treatment-plans/treatment-plan.entities.js';
import {
  allTeeth,
  type EffectKind,
  isWellFormed,
  type Surface,
  surfaces,
} from '../chart.js';
import type { ServiceEffect } from '../dental.entities.js';
import { DentalRepository } from '../dental.repository.js';

/** What each service of the clinic does to a tooth, and what a plan must say about the tooth because of it. */
@Injectable()
export class ServiceEffectsService {
  constructor(
    private readonly dental: DentalRepository,
    private readonly services: ServicesService,
    private readonly specializations: ClinicSpecializationsService,
  ) {}

  /** A branch account sees those of its main clinic. */
  list(user: AuthUser): Promise<ServiceEffect[]> {
    return this.dental.effectsOf(user.roleClinicIds[0]);
  }

  async set(
    user: AuthUser,
    serviceId: string,
    effect: EffectKind | null,
  ): Promise<void> {
    const { service } = await this.services.get(user, serviceId);
    if (!user.clinicIds.includes(service.clinicId)) {
      throw new AppException(HttpStatus.FORBIDDEN, 'FORBIDDEN');
    }
    await this.assertDental(service.clinicId, service.clinicSpecializationId);
    await this.dental.setEffect(service.clinicId, serviceId, effect);
  }

  async assertDental(
    mainClinicId: string,
    clinicSpecializationId: string,
  ): Promise<void> {
    if (!(await this.isDental(mainClinicId, clinicSpecializationId))) {
      throw new AppException(HttpStatus.CONFLICT, 'NOT_DENTAL');
    }
  }

  /** For the steps of a treatment plan, before they are written. */
  async checkSteps(
    { mainClinicId, clinicSpecializationId }: TreatmentPlan,
    steps: StepPlace[],
  ): Promise<void> {
    if (!(await this.isDental(mainClinicId, clinicSpecializationId))) {
      if (steps.some((step) => step.teeth.length + step.surfaces.length > 0)) {
        throw new AppException(HttpStatus.CONFLICT, 'NOT_DENTAL');
      }
      return;
    }
    const effects = await this.dental.effectsOf(
      mainClinicId,
      steps.map(({ serviceId }) => serviceId),
    );
    for (const { serviceId, teeth, surfaces: sent } of steps) {
      const isKnown =
        teeth.every((tooth) => allTeeth.includes(tooth)) &&
        sent.every((side) => (surfaces as readonly string[]).includes(side)) &&
        (teeth.length > 0 || sent.length === 0);
      if (!isKnown) {
        throw new AppException(HttpStatus.BAD_REQUEST, 'TOOTH_INVALID');
      }
      const kind = effects.find((one) => one.serviceId === serviceId)?.effect;
      if (!kind) continue;
      if (teeth.length === 0) {
        throw new AppException(HttpStatus.CONFLICT, 'TOOTH_REQUIRED');
      }
      if (!isWellFormed({ kind, teeth, surfaces: sent as Surface[] })) {
        throw new AppException(HttpStatus.BAD_REQUEST, 'TOOTH_INVALID');
      }
    }
  }

  private async isDental(mainClinicId: string, id: string): Promise<boolean> {
    const names = await this.specializations.namesOf(mainClinicId, [id]);
    return names.get(id)?.moduleKey === 'dental';
  }
}
