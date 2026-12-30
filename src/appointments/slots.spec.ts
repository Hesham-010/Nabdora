import type { ClinicClosure } from '../specializations/specialization.entities.js';
import { momentOf } from '../time/cairo-time.js';
import { type DoctorTime, freeSlots, shiftAround } from './slots.js';

const time = (data: Partial<DoctorTime> = {}): DoctorTime => ({
  clinicId: 'main',
  userId: 'doctor',
  weekday: 4, // Thursday
  startsAt: '21:00:00',
  endsAt: '01:00:00',
  slotMinutes: 30,
  ...data,
});
const closure = (data: Partial<ClinicClosure>) =>
  ({ clinicId: 'main', userId: null, ...data }) as ClinicClosure;
const THURSDAY = '2027-01-07';
const FRIDAY = '2027-01-08';

const free = (options: Partial<Parameters<typeof freeSlots>[0]> = {}) =>
  freeSlots({
    times: [time()],
    closures: [],
    busy: [],
    days: [THURSDAY, FRIDAY],
    after: new Date(0),
    ...options,
  });
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  hour: '2-digit',
  minute: '2-digit',
});
const starts = (days: ReturnType<typeof freeSlots>) =>
  days.flatMap(({ slots }) => slots.map((slot) => clock.format(slot.startsAt)));

describe('freeSlots', () => {
  it('cuts a time into visits, and leaves what is after midnight on the day of the shift', () => {
    const days = free();
    expect(days.map(({ day }) => day)).toEqual([THURSDAY]);
    expect(starts(days)).toEqual([
      '21:00',
      '21:30',
      '22:00',
      '22:30',
      '23:00',
      '23:30',
      '00:00',
      '00:30',
    ]);
  });

  it('leaves out what is taken, in part too, and what has passed', () => {
    const taken = {
      doctorId: 'doctor',
      startsAt: momentOf(THURSDAY, '22:15'),
      endsAt: momentOf(THURSDAY, '22:45'),
    };
    expect(
      starts(free({ busy: [taken], after: momentOf(THURSDAY, '21:00') })),
    ).toEqual(['21:30', '23:00', '23:30', '00:00', '00:30']);
    expect(
      starts(free({ busy: [{ ...taken, doctorId: 'other' }] })),
    ).toHaveLength(8);
  });

  it('fits a longer visit only where it ends in time', () => {
    expect(starts(free({ minutes: 90 })).at(-1)).toBe('23:30');
  });

  it('closes a shift by its own day, for the place or the doctor', () => {
    const on = (day: string, data = {}) =>
      free({ closures: [closure({ fromDate: day, toDate: day, ...data })] });
    expect(on(THURSDAY)).toEqual([]);
    expect(on(THURSDAY, { userId: 'doctor' })).toEqual([]);
    expect(starts(on(FRIDAY))).toHaveLength(8);
    expect(starts(on(THURSDAY, { userId: 'other' }))).toHaveLength(8);
    expect(starts(on(THURSDAY, { clinicId: 'branch' }))).toHaveLength(8);
  });

  it('has an hour less on the night the clocks go forward', () => {
    expect(starts(free({ days: ['2027-04-29'] }))).toEqual([
      '21:00',
      '21:30',
      '22:00',
      '22:30',
      '23:00',
      '23:30',
    ]);
  });

  it('puts two times of one day together', () => {
    const days = free({
      times: [time(), time({ startsAt: '10:00', endsAt: '11:00' })],
    });
    expect(days).toHaveLength(1);
    expect(starts(days).slice(0, 3)).toEqual(['10:00', '10:30', '21:00']);
  });
});

describe('shiftAround', () => {
  const around = (day: string, from: string, to: string) =>
    shiftAround([time()], {
      startsAt: momentOf(day, from),
      endsAt: momentOf(day, to),
    })?.day;

  it('finds the shift that holds the whole visit', () => {
    expect(around(THURSDAY, '21:10', '21:50')).toBe(THURSDAY);
    expect(around(FRIDAY, '00:30', '01:00')).toBe(THURSDAY);
    expect(around(FRIDAY, '00:45', '01:15')).toBeUndefined();
    expect(around(THURSDAY, '20:45', '21:15')).toBeUndefined();
    expect(around(THURSDAY, '00:30', '01:00')).toBeUndefined();
  });
});
