import type {
  ClinicClosure,
  SpecializationTime,
} from '../specializations/specialization.entities.js';
import {
  addDays,
  type Day,
  dayOf,
  momentOf,
  weekdayOf,
} from '../time/cairo-time.js';

const MINUTE = 60_000;

/** A weekly time of a doctor in one place. */
export type DoctorTime = Pick<
  SpecializationTime,
  'clinicId' | 'userId' | 'weekday' | 'startsAt' | 'endsAt' | 'slotMinutes'
>;

export interface Slot {
  startsAt: Date;
  endsAt: Date;
}

/** The free slots of one doctor in one place, on one day of work. */
export interface DoctorDay {
  day: Day;
  clinicId: string;
  doctorId: string;
  slots: Slot[];
}

/** When a weekly time starts and ends on `day`. After midnight still belongs to that day's shift. */
const shiftOf = (time: DoctorTime, day: Day): Slot => ({
  startsAt: momentOf(day, time.startsAt),
  endsAt: momentOf(
    time.endsAt > time.startsAt ? day : addDays(day, 1),
    time.endsAt,
  ),
});

export const isClosed = (
  closures: ClinicClosure[],
  { clinicId, doctorId, day }: Pick<DoctorDay, 'clinicId' | 'doctorId' | 'day'>,
): boolean =>
  closures.some(
    (closure) =>
      closure.clinicId === clinicId &&
      (!closure.userId || closure.userId === doctorId) &&
      closure.fromDate <= day &&
      day <= closure.toDate,
  );

/** The doctor's time that holds the whole of `slot`, and the day of its shift. */
export function shiftAround(
  times: DoctorTime[],
  { startsAt, endsAt }: Slot,
): { time: DoctorTime; day: Day } | undefined {
  const day = dayOf(startsAt);
  for (const shiftDay of [day, addDays(day, -1)]) {
    for (const time of times) {
      if (time.weekday !== weekdayOf(shiftDay)) continue;
      const shift = shiftOf(time, shiftDay);
      if (shift.startsAt <= startsAt && endsAt <= shift.endsAt) {
        return { time, day: shiftDay };
      }
    }
  }
  return undefined;
}

/** What is left of the doctors' weekly times on these days, in order. A day with nothing left is not in it. */
export function freeSlots({
  times,
  closures,
  busy,
  days,
  after,
  minutes,
}: {
  times: DoctorTime[];
  closures: ClinicClosure[];
  /** The appointments these doctors have, in any place. */
  busy: (Slot & { doctorId: string })[];
  days: Day[];
  /** Slots start after this moment. */
  after: Date;
  /** Instead of the length of a visit in each time. */
  minutes?: number;
}): DoctorDay[] {
  // A doctor may have two times on one day.
  const byDoctor = new Map<string, DoctorDay>();
  const found = days.flatMap((day) =>
    times
      .filter(({ weekday }) => weekday === weekdayOf(day))
      .map((time): DoctorDay => {
        const { clinicId, userId: doctorId } = time;
        const at = { day, clinicId, doctorId };
        if (isClosed(closures, at)) return { ...at, slots: [] };
        const shift = shiftOf(time, day);
        const taken = busy.filter((other) => other.doctorId === doctorId);
        const length = (minutes ?? time.slotMinutes) * MINUTE;
        const slots: Slot[] = [];
        for (
          let start = shift.startsAt.getTime();
          start + length <= shift.endsAt.getTime();
          start += time.slotMinutes * MINUTE
        ) {
          const slot = {
            startsAt: new Date(start),
            endsAt: new Date(start + length),
          };
          if (
            slot.startsAt > after &&
            !taken.some(
              (other) =>
                other.startsAt < slot.endsAt && slot.startsAt < other.endsAt,
            )
          ) {
            slots.push(slot);
          }
        }
        return { ...at, slots };
      }),
  );
  for (const one of found) {
    const key = `${one.day} ${one.clinicId} ${one.doctorId}`;
    const slots = [...(byDoctor.get(key)?.slots ?? []), ...one.slots];
    slots.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
    byDoctor.set(key, { ...one, slots });
  }
  return [...byDoctor.values()]
    .filter(({ slots }) => slots.length > 0)
    .sort(
      (a, b) => a.slots[0].startsAt.getTime() - b.slots[0].startsAt.getTime(),
    );
}
