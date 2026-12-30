import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../../auth/principals.js';
import { ClinicsService } from '../../clinics/services/clinics.service.js';
import type { ListQueryDto } from '../../database/list-query.dto.js';
import type { ListConfig } from '../../database/list-query.js';
import { AppException } from '../../errors/app.exception.js';
import { onConstraint } from '../../errors/on-constraint.js';
import { ClosuresRepository } from '../closures.repository.js';
import { SpecializationDoctorsRepository } from '../specialization-doctors.repository.js';
import type {
  ClinicClosure,
  SpecializationTime,
} from '../specialization.entities.js';
import { SpecializationTimesRepository } from '../specialization-times.repository.js';
import { fitsOneSlot } from '../visit-slots.js';
import { ClinicSpecializationsService } from './clinic-specializations.service.js';

export const timeList: ListConfig = {
  alias: 'time',
  filters: {
    clinicId: { column: 'time.clinicId', op: 'eq' },
    userId: { column: 'time.userId', op: 'eq' },
    weekday: { column: 'time.weekday', op: 'eq' },
  },
  search: [],
  sort: { weekday: ['time.weekday', 'time.startsAt'] },
  defaultSort: 'weekday',
};

export const closureList: ListConfig = {
  alias: 'closure',
  filters: {
    clinicId: { column: 'closure.clinicId', op: 'eq' },
    userId: { column: 'closure.userId', op: 'eq' },
    /** The ones that have not ended before this day. */
    from: { column: 'closure.toDate', op: 'gte' },
  },
  search: [],
  sort: { fromDate: 'closure.fromDate' },
  defaultSort: '-fromDate',
};

type TimeData = Pick<
  SpecializationTime,
  'weekday' | 'startsAt' | 'endsAt' | 'slotMinutes'
>;

const overlap = onConstraint({
  doctor_times_no_overlap: 'DOCTOR_TIME_OVERLAP',
});

/** When doctors work and when they are off. Every row belongs to a place the user may use. */
@Injectable()
export class DoctorScheduleService {
  constructor(
    private readonly times: SpecializationTimesRepository,
    private readonly closures: ClosuresRepository,
    private readonly doctors: SpecializationDoctorsRepository,
    private readonly own: ClinicSpecializationsService,
    private readonly clinics: ClinicsService,
  ) {}

  async listTimes(
    user: AuthUser,
    id: string,
    query: ListQueryDto,
  ): Promise<[SpecializationTime[], number]> {
    await this.own.find(user, id);
    return this.times.listOf(user.clinicIds, id, query, timeList);
  }

  async addTime(
    user: AuthUser,
    id: string,
    data: TimeData & { clinicId: string; userId: string },
  ): Promise<SpecializationTime> {
    const { clinicId: mainId } = await this.own.find(user, id);
    const doctor = await this.doctors.findDoctor([mainId], id, data.userId);
    if (
      !doctor ||
      (await this.clinics.mainIdOf(user.clinicIds, data.clinicId)) !== mainId
    ) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
    assertSlotFits(data);
    return this.times
      .insert(user.clinicIds, { ...data, specializationDoctorId: doctor.id })
      .catch(overlap);
  }

  async updateTime(
    user: AuthUser,
    id: string,
    timeId: string,
    changes: Partial<TimeData>,
  ): Promise<SpecializationTime> {
    const time = await this.findTime(user, id, timeId);
    const sent = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    );
    const next: SpecializationTime = { ...time, ...sent };
    assertSlotFits(next);
    await this.times.update(user.clinicIds, timeId, sent).catch(overlap);
    return next;
  }

  async deleteTime(user: AuthUser, id: string, timeId: string): Promise<void> {
    await this.findTime(user, id, timeId);
    await this.times.delete(user.clinicIds, timeId);
  }

  listClosures(
    user: AuthUser,
    query: ListQueryDto,
  ): Promise<[ClinicClosure[], number]> {
    return this.closures.list(user.clinicIds, query, closureList);
  }

  async addClosure(
    user: AuthUser,
    data: Pick<ClinicClosure, 'clinicId' | 'fromDate' | 'toDate'> &
      Partial<Pick<ClinicClosure, 'userId' | 'reason'>>,
  ): Promise<ClinicClosure> {
    const mainId = await this.clinics.mainIdOf(user.clinicIds, data.clinicId);
    if (data.userId) await this.own.assertStaff(mainId, data.userId);
    if (data.toDate < data.fromDate) {
      throw new AppException(HttpStatus.BAD_REQUEST, 'CLOSURE_DATES_REVERSED');
    }
    return this.closures.insert(user.clinicIds, { ...data });
  }

  async deleteClosure(user: AuthUser, id: string): Promise<void> {
    if (!(await this.closures.delete(user.clinicIds, id))) {
      throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    }
  }

  // For bookings: the caller checks who may see these places.

  /** The weekly times of a specialization in these places. */
  weekOf(
    placeIds: string[],
    clinicSpecializationId: string,
  ): Promise<SpecializationTime[]> {
    return this.times.findWeek(placeIds, clinicSpecializationId);
  }

  /** The closures that have not ended before this day. */
  closuresFrom(placeIds: string[], day: string): Promise<ClinicClosure[]> {
    return this.closures.findFrom(placeIds, day);
  }

  private async findTime(
    user: AuthUser,
    id: string,
    timeId: string,
  ): Promise<SpecializationTime> {
    const time = await this.times.findOneOf(user.clinicIds, id, timeId);
    if (!time) throw new AppException(HttpStatus.NOT_FOUND, 'NOT_FOUND');
    return time;
  }
}

function assertSlotFits(time: TimeData): void {
  if (!fitsOneSlot(time)) {
    throw new AppException(HttpStatus.BAD_REQUEST, 'TIME_SHORTER_THAN_SLOT');
  }
}
