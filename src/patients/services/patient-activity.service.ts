import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import type { Clinic } from '../../clinics/clinic.entity.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import type { User } from '../../users/user.entity.js';
import type { PatientActivity } from '../patient.entities.js';
import { PatientActivityRepository } from '../patient-records.repositories.js';
import { PatientAccessService } from './patient-access.service.js';

export const activityList: ListConfig = {
  alias: 'activity',
  filters: {
    userId: { column: 'activity.userId', op: 'eq' },
    action: { column: 'activity.action', op: 'eq' },
  },
  search: [],
  sort: { createdAt: 'activity.createdAt' },
  defaultSort: '-createdAt',
};

export interface ActivityNames {
  staff: Map<string | null, User>;
  places: Clinic[];
}

/** Who opened or changed what in a patient's file. */
@Injectable()
export class PatientActivityService {
  constructor(
    private readonly activity: PatientActivityRepository,
    private readonly access: PatientAccessService,
  ) {}

  async list(
    user: AuthUser,
    id: string,
    query: ListQueryDto,
  ): Promise<[PatientActivity[], number, ActivityNames]> {
    const scope = await this.access.scopeOf(user);
    const patient = await this.access.find(scope, id);
    const [rows, total] = await this.activity
      .listOf(patient, query, activityList)
      .getManyAndCount();
    const staff = await this.access.staffOf(
      patient.mainClinicId,
      rows.map(({ userId }) => userId),
    );
    return [rows, total, { staff, places: scope.family }];
  }
}
