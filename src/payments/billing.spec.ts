import { dueOf, inPounds, priceOf, share } from './billing.js';

const codeOf = (run: () => unknown) => {
  try {
    return run();
  } catch (error) {
    return (error as { code: string }).code;
  }
};
const fixed = { priceType: 'fixed', price: 500 } as const;
const from = { priceType: 'from', price: 500 } as const;
const later = { priceType: 'after_exam', price: null } as const;

describe('the price on an invoice', () => {
  it.each([
    [fixed, undefined, undefined, 500],
    [fixed, undefined, 400, 'PRICE_IS_FIXED'],
    [fixed, 300, undefined, 300], // the price on the day of the visit
    [from, undefined, undefined, 500],
    [from, undefined, 700, 700],
    [from, undefined, 499, 'PRICE_TOO_LOW'],
    [from, 800, 700, 'PRICE_IS_FIXED'],
    [later, null, undefined, 'PRICE_REQUIRED'],
    [later, null, 0, 0],
    [later, 900, undefined, 900],
  ])('%o, recorded %s, sent %s: %s', (service, recorded, sent, expected) => {
    expect(codeOf(() => priceOf(service, recorded, sent))).toBe(expected);
  });
});

it('owes the total without discounts and payments, and nothing once voided', () => {
  const sums = { paid: 300, discount: 100 };
  expect(dueOf({ total: 1000, voidedAt: null }, sums)).toBe(600);
  expect(dueOf({ total: 1000, voidedAt: new Date() }, sums)).toBe(0);
});

it('pays the first invoice in full before the next', () => {
  const owed = [{ due: 300 }, { due: 0 }, { due: 500 }, { due: 100 }];
  expect(share(700, owed)).toEqual([
    { to: owed[0], amount: 300 },
    { to: owed[2], amount: 400 },
  ]);
});

it('writes an amount as people read it', () => {
  expect([50_000, 1_050_050].map(inPounds)).toEqual(['500', '10,500.50']);
});
