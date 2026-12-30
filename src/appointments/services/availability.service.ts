import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../errors/app.exception.js';
import { ClinicSpecializationsService } from '../../specializations/services/clinic-specializations.service.js';
import { DoctorScheduleService } from '../../specializations/services/doctor-schedule.service.js';
import {
  addDays,
  type Day,
  dayOf,
  momentOf,
  today,
} from '../../time/cairo-time.js';
import type { User } from '../../users/user.entity.js';
import type { Appointment } from '../appointment.entities.js';
import { AppointmentsRepository } from '../appointments.repository.js';
import {
  type DoctorDay,
  freeSlots,
  isClosed,
  shiftAround,
  type Slot,
} from '../slots.js';

const MINUTE = 60_000;
/** Outside the doctor's times there is no length of a visit to take. */
const DEFAULT_MINUTES = 30;

export interface SlotSearch {
  mainClinicId: string;
  placeIds: string[];
  clinicSpecializationId: string;
  doctorId?: string;
  from: Day;
  days: number;
  minutes?: number;
  /** The first moment that can be booked. Now, when left out. */
  after?: Date;
}

export interface FreeDays {
  days: DoctorDay[];
  doctors: Map<string, User>;
}

/** A time asked for, with one doctor in one place. */
export interface Request {
  mainClinicId: string;
  clinicId: string;
  clinicSpecializationId: string;
  doctorId: string;
  startsAt: Date;
}

type Timing = Pick<
  Appointment,
  'startsAt' | 'endsAt' | 'workDay' | 'isOutsideHours'
>;

/** When doctors can be booked. The caller checks who may see these places. */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly appointments: AppointmentsRepository,
    private readonly schedule: DoctorScheduleService,
    private readonly specializations: ClinicSpecializationsService,
  ) {}

  async search(search: SlotSearch): Promise<FreeDays> {
    const { mainClinicId, placeIds, clinicSpecializationId } = search;
    const doctors = new Map(
      (
        await this.specializations.doctorsOf(
          mainClinicId,
          clinicSpecializationId,
        )
      )
        .filter(({ id }) => !search.doctorId || id === search.doctorId)
        .map((doctor) => [doctor.id, doctor]),
    );
    const now = new Date();
    const after =
      search.after && search.after > now
        ? // A slot may start exactly at the end of the notice.
          new Date(search.after.getTime() - 1)
        : now;
    // Last night's shift may still go on.
    const first = search.from <= today() ? addDays(today(), -1) : search.from;
    const last = addDays(search.from, search.days - 1);
    const days: Day[] = [];
    for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);

    const [times, closures, busy] = await Promise.all([
      this.schedule.weekOf(placeIds, clinicSpecializationId),
      this.schedule.closuresFrom(placeIds, first),
      this.appointments.findBusy(
        mainClinicId,
        [...doctors.keys()],
        momentOf(first, '00:00'),
        momentOf(addDays(last, 2), '00:00'),
      ),
    ]);
    return {
      doctors,
      days: freeSlots({
        times: times.filter(({ userId }) => doctors.has(userId)),
        closures,
        busy,
        days,
        after,
        minutes: search.minutes,
      }),
    };
  }

  /** For the website: only one of the free slots it shows. */
  async takeSlot(
    request: Request,
    { after, lastDay }: { after: Date; lastDay: Day },
  ): Promise<Timing> {
    const { startsAt, clinicId, ...rest } = request;
    const day = dayOf(startsAt);
    const { days } = await this.search({
      ...rest,
      placeIds: [clinicId],
      from: addDays(day, -1),
      days: 2,
      after,
    });
    for (const { day: workDay, slots } of days) {
      const slot = slots.find(
        (free) => free.startsAt.getTime() === startsAt.getTime(),
      );
      if (slot && workDay <= lastDay) {
        return { ...slot, workDay, isOutsideHours: false };
      }
    }
    throw new AppException(HttpStatus.CONFLICT, 'SLOT_TAKEN');
  }

  /** For the staff: any time that is not in a closure, and outside the doctor's times once they confirm it. */
  async check(
    request: Request,
    {
      minutes,
      allowOutsideHours = false,
    }: { minutes?: number; allowOutsideHours?: boolean },
  ): Promise<Timing> {
    const { mainClinicId, clinicId, clinicSpecializationId } = request;
    const { doctorId, startsAt } = request;
    if (startsAt <= new Date()) {
      throw new AppException(HttpStatus.CONFLICT, 'APPOINTMENT_IN_PAST');
    }
    const doctors = await this.specializations.doctorsOf(
      mainClinicId,
      clinicSpecializationId,
    );
    if (!doctors.some(({ id }) => id === doctorId)) {
      throw new AppException(HttpStatus.CONFLICT, 'NOT_A_DOCTOR');
    }
    const times = (
      await this.schedule.weekOf([clinicId], clinicSpecializationId)
    ).filter(({ userId }) => userId === doctorId);
    const slotOf = (length: number): Slot => ({
      startsAt,
      endsAt: new Date(startsAt.getTime() + length * MINUTE),
    });
    const length =
      minutes ??
      shiftAround(times, slotOf(1))?.time.slotMinutes ??
      DEFAULT_MINUTES;
    const slot = slotOf(length);
    const shift = shiftAround(times, slot);
    const workDay = shift?.day ?? dayOf(startsAt);
    if (
      isClosed(await this.schedule.closuresFrom([clinicId], workDay), {
        clinicId,
        doctorId,
        day: workDay,
      })
    ) {
      throw new AppException(HttpStatus.CONFLICT, 'DOCTOR_OFF');
    }
    if (!shift && !allowOutsideHours) {
      throw new AppException(HttpStatus.CONFLICT, 'OUTSIDE_DOCTOR_HOURS');
    }
    return { ...slot, workDay, isOutsideHours: !shift };
  }
}
