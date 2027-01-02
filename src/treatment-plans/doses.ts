import {
  addDays,
  type Day,
  dayOf,
  momentOf,
  weekdayOf,
} from '../time/cairo-time.js';
import type { PlanMedication } from './treatment-plan.entities.js';

type Schedule = Pick<
  PlanMedication,
  'times' | 'weekdays' | 'startsOn' | 'endsOn' | 'stoppedAt'
>;

/** Whether the patient takes it on this day. */
export const isTakenOn = (
  { weekdays, startsOn, endsOn, stoppedAt }: Omit<Schedule, 'times'>,
  day: Day,
): boolean =>
  !stoppedAt &&
  day >= startsOn &&
  (!endsOn || day <= endsOn) &&
  (!weekdays || weekdays.includes(weekdayOf(day)));

/** The times to take it on this day, such as 09:00. Empty for one that is taken when needed. */
export const timesOn = (schedule: Schedule, day: Day): string[] =>
  isTakenOn(schedule, day)
    ? schedule.times.map((time) => time.slice(0, 5)).sort()
    : [];

/** The first dose after this moment, or null when there is none left. */
export function nextDose(schedule: Schedule, after: Date): Date | null {
  const today = dayOf(after);
  const first = schedule.startsOn > today ? schedule.startsOn : today;
  // Today's may be over, and then the same weekday comes a week later.
  for (let i = 0; i <= 7; i++) {
    const day = addDays(first, i);
    for (const time of timesOn(schedule, day)) {
      const dose = momentOf(day, time);
      if (dose > after) return dose;
    }
  }
  return null;
}
