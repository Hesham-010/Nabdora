import { momentOf } from '../time/cairo-time.js';
import { nextDose, timesOn } from './doses.js';

const daily = {
  times: ['21:00:00', '09:00:00'],
  weekdays: null,
  startsOn: '2027-01-10', // a Sunday
  endsOn: '2027-01-12',
  stoppedAt: null,
};
const next = (schedule: object, day: string, time: string) =>
  nextDose({ ...daily, ...schedule }, momentOf(day, time));

describe('the doses of a medicine', () => {
  it.each([
    [{}, '2027-01-08', '12:00', ['2027-01-10', '09:00']],
    [{}, '2027-01-10', '09:00', ['2027-01-10', '21:00']],
    [{}, '2027-01-10', '23:30', ['2027-01-11', '09:00']],
    [{}, '2027-01-12', '21:00', null],
    [{ endsOn: null }, '2028-05-05', '22:00', ['2028-05-06', '09:00']],
    [
      { weekdays: [0], endsOn: null },
      '2027-01-10',
      '21:00',
      ['2027-01-17', '09:00'],
    ],
    [{ weekdays: [1, 2] }, '2027-01-10', '08:00', ['2027-01-11', '09:00']],
    [{ times: [] }, '2027-01-10', '08:00', null],
    [{ stoppedAt: new Date() }, '2027-01-10', '08:00', null],
  ] as const)('%o after %s %s', (schedule, day, time, expected) => {
    expect(next(schedule, day, time)).toEqual(
      expected && momentOf(expected[0], expected[1]),
    );
  });

  it('keeps the hour on the clock when it changes for summer', () => {
    // Egypt's clock goes forward on the last Friday of April.
    const before = next({ endsOn: null }, '2027-04-28', '22:00')!;
    const after = next({ endsOn: null }, '2027-04-30', '22:00')!;
    expect(after.getTime() - before.getTime()).toBe(47 * 3_600_000);
  });

  it('lists the times of a day in order', () => {
    expect(timesOn(daily, '2027-01-11')).toEqual(['09:00', '21:00']);
    expect(timesOn(daily, '2027-01-13')).toEqual([]);
  });
});
