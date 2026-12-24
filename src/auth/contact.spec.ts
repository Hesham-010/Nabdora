import { normalizePhone } from './contact.js';

describe('normalizePhone', () => {
  it('gives one form for every way of writing a number', () => {
    for (const phone of [
      '01001234567',
      '٠١٠٠١٢٣٤٥٦٧',
      '+20 100 123 4567',
      '0020-100-123-4567',
      '(0100) 123-4567',
    ]) {
      expect(normalizePhone(phone)).toBe('+201001234567');
    }
  });

  it('leaves foreign numbers and text for validation', () => {
    expect(normalizePhone('+966501234567')).toBe('+966501234567');
    expect(normalizePhone('x01001234567')).toBe('x01001234567');
  });
});
