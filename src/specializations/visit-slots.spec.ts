import { fitsOneSlot } from './visit-slots.js';

describe('fitsOneSlot', () => {
  it.each([
    ['17:00', '21:00', 30, true],
    ['17:00', '17:30', 30, true],
    ['17:00', '17:29', 30, false],
    ['20:00', '01:00', 240, true], // past midnight
    ['23:50', '00:10', 30, false],
    ['17:00', '17:00', 5, false], // never a whole day
    ['17:00:00', '18:00:00', 60, true], // as the database gives it
  ])(
    '%s to %s, visits of %i minutes: %s',
    (startsAt, endsAt, slotMinutes, fits) => {
      expect(fitsOneSlot({ startsAt, endsAt, slotMinutes })).toBe(fits);
    },
  );
});
