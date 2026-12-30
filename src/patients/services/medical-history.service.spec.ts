import type { MedicalItem } from '../patient.entities.js';
import { stateOf } from './medical-history.service.js';

const item = (dates: Partial<MedicalItem> = {}) =>
  ({
    section: 'allergy',
    endedAt: null,
    voidedAt: null,
    ...dates,
  }) as MedicalItem;

describe('stateOf', () => {
  it.each([
    ['nobody asked', [], [], 'notAsked'],
    ['asked, and none', [], ['allergy'], 'none'],
    ['none of another section', [], ['chronic'], 'notAsked'],
    ['an active item', [item()], [], 'hasItems'],
    ['an ended item', [item({ endedAt: new Date() })], [], 'hasItems'],
    [
      'none now, after one ended',
      [item({ endedAt: new Date() })],
      ['allergy'],
      'none',
    ],
    ['only a mistake', [item({ voidedAt: new Date() })], [], 'notAsked'],
  ] as const)('%s', (_, items, none, state) => {
    expect(stateOf('allergy', [...items], [...none])).toBe(state);
  });
});
