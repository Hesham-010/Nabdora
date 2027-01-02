import {
  allTeeth,
  conflictsOf,
  isWellFormed,
  replacedBy,
  stageOf,
  type ToothRecord,
} from './chart.js';

const record = (
  kind: ToothRecord['kind'],
  teeth: number | number[] = 16,
  data: Partial<ToothRecord> = {},
): ToothRecord => ({
  kind,
  teeth: [teeth].flat(),
  pontics: [],
  surfaces: [],
  ...data,
});
const kindsGone = (open: ToothRecord[], next: ToothRecord) =>
  replacedBy(open, next).map(({ kind }) => kind);
const codeOf = (open: ToothRecord[], next: ToothRecord) => {
  try {
    replacedBy(open, next);
    return null;
  } catch (error) {
    return (error as { code: string }).code;
  }
};

describe('the rules of the dental chart', () => {
  it('knows 32 permanent teeth and 20 of a child', () => {
    expect(allTeeth).toHaveLength(52);
    expect(allTeeth).toEqual(expect.arrayContaining([11, 48, 51, 85]));
    for (const wrong of [10, 19, 49, 56, 86]) {
      expect(allTeeth).not.toContain(wrong);
    }
  });

  it('wants one tooth, or a bridge inside one jaw, and surfaces only where they mean something', () => {
    const fits = (kind: ToothRecord['kind'], teeth: number[], sides = 0) =>
      isWellFormed({
        kind,
        teeth,
        surfaces: ['mesial' as const].slice(0, sides),
      });
    expect(fits('filling', [16], 1)).toBe(true);
    expect(fits('filling', [16, 17])).toBe(false);
    expect(fits('crown', [16], 1)).toBe(false);
    expect(fits('bridge', [11, 21, 22])).toBe(true);
    expect(fits('bridge', [16])).toBe(false);
    expect(fits('bridge', [16, 46])).toBe(false);
  });

  it('puts a filling in place of the decay on its surfaces only', () => {
    const open = [
      record('caries', 16, { surfaces: ['mesial'] }),
      record('caries', 16, { surfaces: ['distal'] }),
      record('caries', 17, { surfaces: ['mesial'] }),
      record('rootCanal'),
    ];
    const filling = record('filling', 16, { surfaces: ['mesial', 'occlusal'] });
    expect(replacedBy(open, filling)).toEqual([open[0]]);
    expect(replacedBy(open, record('filling'))).toEqual(open.slice(0, 2));
  });

  it('leaves nothing on a tooth that was extracted', () => {
    const open = [record('caries'), record('crown'), record('caries', 17)];
    expect(replacedBy(open, record('extracted'))).toEqual(open.slice(0, 2));
  });

  it('refuses what cannot be true', () => {
    const gone = [record('extracted')];
    expect(codeOf(gone, record('filling'))).toBe('TOOTH_ABSENT');
    expect(codeOf(gone, record('extracted'))).toBe('TOOTH_ABSENT');
    expect(codeOf([], record('implant'))).toBe('TOOTH_PRESENT');
    expect(codeOf([record('unerupted')], record('caries'))).toBe(
      'TOOTH_UNERUPTED',
    );
    expect(codeOf([record('implant')], record('caries'))).toBe(
      'TOOTH_IS_IMPLANT',
    );
    expect(codeOf([record('filling')], record('missing'))).toBe(
      'TOOTH_HAS_RECORDS',
    );
    const bridge = record('bridge', [15, 16, 17], { pontics: [16] });
    expect(codeOf([], bridge)).toBe('TOOTH_PRESENT');
    expect(codeOf([...gone, bridge], record('extracted', 15))).toBe(
      'TOOTH_IN_BRIDGE',
    );
  });

  it('builds an implant, its crown and a bridge over a gap', () => {
    const gone = [record('extracted')];
    expect(kindsGone(gone, record('implant'))).toEqual(['extracted']);
    expect(kindsGone([record('implant')], record('crown'))).toEqual([]);
    const bridge = record('bridge', [15, 16, 17], { pontics: [16] });
    expect(kindsGone([...gone, record('caries', 15)], bridge)).toEqual([
      'caries',
    ]);
  });

  it('puts what was there before the clinic first, and what was done last', () => {
    const order = [
      { kind: 'extracted', isHere: false },
      { kind: 'implant', isHere: false },
      { kind: 'crown', isHere: false },
      { kind: 'caries', isHere: null },
      { kind: 'extracted', isHere: true },
      { kind: 'implant', isHere: true },
      { kind: 'crown', isHere: true },
    ] as const;
    expect(order.map(stageOf)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('shows the teeth that two merged files do not agree on', () => {
    const bridge = record('bridge', [15, 16, 17], { pontics: [16] });
    expect(conflictsOf([record('extracted'), bridge])).toEqual([]);
    expect(
      conflictsOf([
        record('extracted'),
        record('filling'),
        record('caries', 11),
      ]),
    ).toEqual([16]);
    expect(conflictsOf([bridge])).toEqual([16]);
  });
});
