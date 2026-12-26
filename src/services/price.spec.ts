import { changePrice } from './price.js';

describe('changePrice', () => {
  const fixed = { priceType: 'fixed', price: 5000 } as const;
  const afterExam = { priceType: 'after_exam', price: null } as const;

  it.each([
    [null, fixed, fixed],
    [
      null,
      { priceType: 'fixed', price: 0 } as const,
      { priceType: 'fixed', price: 0 },
    ],
    [null, { priceType: 'after_exam' } as const, afterExam],
    [fixed, {}, fixed],
    [fixed, { price: 7000 }, { priceType: 'fixed', price: 7000 }],
    [fixed, { priceType: 'from' } as const, { priceType: 'from', price: 5000 }],
    [fixed, { priceType: 'after_exam' } as const, afterExam],
    [
      afterExam,
      { priceType: 'from', price: 100 } as const,
      { priceType: 'from', price: 100 },
    ],
  ])('%o with %o gives %o', (old, sent, result) => {
    expect(changePrice(old, sent)).toEqual(result);
  });

  it.each([
    [null, { priceType: 'fixed' } as const],
    [null, { priceType: 'after_exam', price: 100 } as const],
    [fixed, { price: null }],
    [afterExam, { price: 100 }],
    [afterExam, { priceType: 'fixed' } as const],
  ])('%o with %o is refused', (old, sent) => {
    expect(() => changePrice(old, sent)).toThrow('PRICE_TYPE_MISMATCH');
  });
});
