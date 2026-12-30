import { isYounger } from './days.js';

describe('isYounger', () => {
  it('counts the birthday itself as the new age', () => {
    expect(isYounger('2008-12-30', 18, '2026-12-29')).toBe(true);
    expect(isYounger('2008-12-30', 18, '2026-12-30')).toBe(false);
  });

  it('counts someone born on 29 February from 1 March', () => {
    expect(isYounger('2008-02-29', 18, '2026-02-28')).toBe(true);
    expect(isYounger('2008-02-29', 18, '2026-03-01')).toBe(false);
  });
});
