import { HttpStatus } from '@nestjs/common';
import { AppException } from '../errors/app.exception.js';

// shortcut: the kinds and the rules below are general knowledge, change them here once a dentist has reviewed them.

const problemKinds = [
  'caries',
  'fracture',
  'retainedRoot',
  'mobility',
  'periapical',
] as const;
/** What a service can do to a tooth. */
export const effectKinds = [
  'filling',
  'rootCanal',
  'crown',
  'veneer',
  'bridge',
  'implant',
  'sealant',
  'extracted',
] as const;
export type EffectKind = (typeof effectKinds)[number];
/** `missing` never grew. */
const presenceKinds = ['missing', 'unerupted', 'impacted'] as const;

export const recordKinds = [
  ...problemKinds,
  ...effectKinds,
  ...presenceKinds,
] as const;
export type RecordKind = (typeof recordKinds)[number];

/** Front to back, the biting side, the cheek side and the tongue side. */
export const surfaces = [
  'mesial',
  'distal',
  'occlusal',
  'buccal',
  'lingual',
] as const;
export type Surface = (typeof surfaces)[number];

const quadrant = (first: number, count: number) =>
  Array.from({ length: count }, (_, index) => first * 10 + index + 1);
/** FDI numbers: 11 to 48 are permanent, 51 to 85 are a child's. */
export const allTeeth = [
  ...[1, 2, 3, 4].flatMap((first) => quadrant(first, 8)),
  ...[5, 6, 7, 8].flatMap((first) => quadrant(first, 5)),
];

/** What the rules need of a record. */
export interface ToothRecord {
  kind: RecordKind;
  teeth: number[];
  /** The false teeth of a bridge. */
  pontics: number[];
  surfaces: Surface[];
}

const isOne = <T extends string>(list: readonly T[], kind: string): kind is T =>
  (list as readonly string[]).includes(kind);
export const isEffect = (kind: RecordKind): kind is EffectKind =>
  isOne(effectKinds, kind);

const WITH_SURFACES: RecordKind[] = [
  'caries',
  'fracture',
  'filling',
  'sealant',
];

/** What is not true any more once the new one is, besides an older one of its own kind. */
const REPLACES: Partial<Record<RecordKind, RecordKind[]>> = {
  filling: ['caries', 'fracture'],
  crown: ['caries', 'fracture', 'veneer'],
  bridge: ['caries', 'fracture', 'veneer', 'crown'],
  implant: ['extracted', 'missing'],
  retainedRoot: ['caries', 'fracture', 'filling', 'crown', 'veneer', 'sealant'],
  impacted: ['unerupted'],
  unerupted: ['impacted'],
};
const ON_IMPLANT: RecordKind[] = ['crown', 'bridge', 'mobility', 'extracted'];
const ON_UNERUPTED: RecordKind[] = [
  'extracted',
  'missing',
  'unerupted',
  'impacted',
];

const refuse = (code: ToothError, tooth: number) =>
  new AppException(HttpStatus.CONFLICT, code, { tooth });
type ToothError =
  | 'TOOTH_ABSENT'
  | 'TOOTH_PRESENT'
  | 'TOOTH_UNERUPTED'
  | 'TOOTH_IS_IMPLANT'
  | 'TOOTH_IN_BRIDGE'
  | 'TOOTH_HAS_RECORDS';

/** Quadrants 1, 2, 5 and 6 are the upper jaw. */
const isUpper = (tooth: number) =>
  [1, 2, 5, 6].includes(Math.floor(tooth / 10));

/** One tooth, or a bridge over several of one jaw, with the surfaces its kind has. */
export function isWellFormed({
  kind,
  teeth,
  surfaces: sent,
}: Omit<ToothRecord, 'pontics'>): boolean {
  const isPlace =
    kind === 'bridge'
      ? teeth.length > 1 &&
        teeth.every((tooth) => isUpper(tooth) === isUpper(teeth[0]))
      : teeth.length === 1;
  return isPlace && (sent.length === 0 || WITH_SURFACES.includes(kind));
}

const has = (records: ToothRecord[], ...kinds: RecordKind[]) =>
  records.some(({ kind }) => kinds.includes(kind));
const on = <T extends ToothRecord>(records: T[], tooth: number) =>
  records.filter(({ teeth }) => teeth.includes(tooth));

export const isAbsent = (open: ToothRecord[], tooth: number): boolean =>
  has(on(open, tooth), 'extracted', 'missing');

function assertPossible(open: ToothRecord[], next: ToothRecord): void {
  for (const tooth of next.teeth) {
    const own = on(open, tooth);
    const absent = isAbsent(open, tooth);
    const fillsGap = next.kind === 'implant' || next.pontics.includes(tooth);
    if (fillsGap && !absent) throw refuse('TOOTH_PRESENT', tooth);
    if (fillsGap) continue;
    if (absent) throw refuse('TOOTH_ABSENT', tooth);
    if (has(own, 'unerupted') && !ON_UNERUPTED.includes(next.kind)) {
      throw refuse('TOOTH_UNERUPTED', tooth);
    }
    if (has(own, 'implant') && !ON_IMPLANT.includes(next.kind)) {
      throw refuse('TOOTH_IS_IMPLANT', tooth);
    }
    if (next.kind === 'extracted' && has(own, 'bridge')) {
      throw refuse('TOOTH_IN_BRIDGE', tooth);
    }
    if (
      (next.kind === 'missing' || next.kind === 'unerupted') &&
      own.some(({ kind }) => !isOne(['unerupted', 'impacted'], kind))
    ) {
      throw refuse('TOOTH_HAS_RECORDS', tooth);
    }
  }
}

function isReplaced(old: ToothRecord, next: ToothRecord): boolean {
  if (!old.teeth.some((tooth) => next.teeth.includes(tooth))) return false;
  if (next.kind === 'extracted' || next.kind === 'missing') return true;
  if (old.kind !== next.kind && !REPLACES[next.kind]?.includes(old.kind)) {
    return false;
  }
  // A filling of one side leaves the decay of another.
  return (
    next.surfaces.length === 0 ||
    old.surfaces.every((side) => next.surfaces.includes(side))
  );
}

/** Which open records the new one takes the place of. Throws when it cannot be true of the tooth. */
export function replacedBy<T extends ToothRecord>(
  open: T[],
  next: ToothRecord,
): T[] {
  assertPossible(open, next);
  return open.filter((old) => isReplaced(old, next));
}

/**
 * The order things became true in one visit: what was there before the clinic,
 * then what the doctor found, then what was done. So an extraction and an
 * implant in one visit work whichever was typed first.
 */
export function stageOf({
  kind,
  isHere,
}: {
  kind: RecordKind;
  isHere: boolean | null;
}): number {
  if (isOne(problemKinds, kind)) return 3;
  const stage =
    kind === 'implant' ? 1 : isEffect(kind) && kind !== 'extracted' ? 2 : 0;
  return isHere ? stage + 4 : stage;
}

/** Teeth whose open records cannot all be true, such as after a merge of two files. */
export const conflictsOf = (open: ToothRecord[]): number[] =>
  allTeeth.filter((tooth) => {
    const own = on(open, tooth);
    const beside = own.filter(
      ({ kind, pontics }) =>
        kind !== 'extracted' && kind !== 'missing' && !pontics.includes(tooth),
    );
    const gaps = own.filter(({ kind }) =>
      isOne(['extracted', 'missing'], kind),
    );
    const isFalseTooth = own.some(({ pontics }) => pontics.includes(tooth));
    return (
      gaps.length > 1 ||
      (gaps.length === 1 && beside.length > 0) ||
      (gaps.length === 0 && isFalseTooth) ||
      own.filter(({ kind }) => kind === 'bridge').length > 1
    );
  });
