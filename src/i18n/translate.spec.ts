import type { Request } from 'express';
import { messages } from './messages.js';
import { requestLang, translate } from './translate.js';

describe('translations', () => {
  it('uses the same placeholders in both languages', () => {
    const placeholders = (text: string) => text.match(/\{\w+\}/g)?.sort() ?? [];
    for (const [key, { ar, en }] of Object.entries(messages)) {
      expect(placeholders(ar), key).toEqual(placeholders(en));
    }
  });

  it('fills placeholders and joins lists', () => {
    expect(translate('en', 'validation.min', { 0: 5 })).toContain('is 5.');
    expect(translate('ar', 'validation.isIn', { 0: ['a', '$&'] })).toContain(
      'a, $&',
    );
  });

  it.each([
    ['en', 'en'],
    ['EN-us', 'en'],
    ['ar', 'ar'],
    ['fr', 'ar'],
    ['', 'ar'],
    [undefined, 'ar'],
  ])('reads x-lang %s as %s', (header, lang) => {
    const request = { headers: { 'x-lang': header } } as unknown as Request;
    expect(requestLang(request)).toBe(lang);
  });
});
