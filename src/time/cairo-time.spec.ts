import {
  addDays,
  dayOf,
  momentOf,
  readableMoment,
  weekdayOf,
} from './cairo-time.js';

// In 2027 Egypt's clocks go forward at 00:00 on Friday 30 April, and back at the end of Thursday 28 October.
describe('Cairo time', () => {
  it.each([
    ['2026-12-30', '17:30', '2026-12-30T15:30:00.000Z'],
    ['2027-07-01', '17:30:00', '2027-07-01T14:30:00.000Z'],
    ['2027-01-01', '00:10', '2026-12-31T22:10:00.000Z'],
    ['2027-04-29', '23:30', '2027-04-29T21:30:00.000Z'],
    ['2027-04-30', '01:00', '2027-04-29T22:00:00.000Z'],
    ['2027-10-28', '22:30', '2027-10-28T19:30:00.000Z'],
    ['2027-10-29', '00:00', '2027-10-28T22:00:00.000Z'],
  ])('%s %s is %s', (day, time, moment) => {
    expect(momentOf(day, time).toISOString()).toBe(moment);
  });

  it('knows the day in Egypt, not in UTC', () => {
    expect(dayOf(new Date('2026-12-30T22:30:00Z'))).toBe('2026-12-31');
    expect(dayOf(new Date('2026-12-30T21:30:00Z'))).toBe('2026-12-30');
  });

  it('counts days across a month and a change of the clock', () => {
    expect(addDays('2027-04-29', 2)).toBe('2027-05-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(weekdayOf('2027-01-03')).toBe(0);
  });

  it('writes a moment for a person', () => {
    const date = new Date('2026-12-30T15:30:00Z');
    expect(readableMoment(date, 'ar')).toContain('30 ديسمبر');
    expect(readableMoment(date, 'ar')).toContain('5:30');
    expect(readableMoment(date, 'en')).toMatch(
      /Wednesday 30 December.*5:30 pm/,
    );
  });
});
